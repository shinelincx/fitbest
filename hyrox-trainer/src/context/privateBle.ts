import { ThinkFitConsole, decodeFrame } from '../../../fit-best-trainer/src/ble/thinkfit'
import { parsePrivateTreadmillData, privateTreadmillControl, selectPrivateTreadmillCharacteristics, TREADMILL_TELEMETRY_REQUEST } from '../../../fit-best-trainer/src/ble/privateTreadmill'
import { CARDIO_STATUS_REQUEST, CARDIO_DATA_REQUEST, parsePrivateCardioPacket, privateCardioControl } from '../../../fit-best-trainer/src/ble/privateCardio'
import type { DeviceMetrics } from '../../../race-trainer-shared/ftms'

export async function connectPrivate(server: BluetoothRemoteGATTServer, treadmill: boolean, receive: (metrics: DeviceMetrics) => void) {
  const service = await server.getPrimaryService(0xfff0)
  const chars = await service.getCharacteristics()
  const pair = selectPrivateTreadmillCharacteristics(chars)
  const rx = chars.find(c => c.uuid === pair?.notify.uuid)
  const tx = chars.find(c => c.uuid === pair?.write.uuid)
  if (!rx || !tx) throw new Error('器械缺少私有协议读写通道')
  let confirm = () => {}
  const reply = new Promise<void>(resolve => { confirm = resolve })
  const client = new ThinkFitConsole({
    async subscribe(listener) {
      function notify() {
        const value = rx!.value
        if (!value) return
        const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        const frame = decodeFrame(bytes)
        if (!frame) return
        listener(bytes)
        const packet = treadmill ? null : parsePrivateCardioPacket(bytes)
        const metrics = treadmill ? parsePrivateTreadmillData(bytes) : packet?.metrics
        if (packet || (treadmill && frame.cmd === 0x51 && (bytes.length === 17 || frame.sub === 2))) confirm()
        if (metrics) receive(metrics)
      }
      await rx!.startNotifications()
      rx!.addEventListener('characteristicvaluechanged', notify)
      return () => rx!.removeEventListener('characteristicvaluechanged', notify)
    },
    writeWithoutResponse: bytes => tx.properties.writeWithoutResponse ? tx.writeValueWithoutResponse(bytes) : tx.writeValueWithResponse(bytes),
  })
  const status = treadmill ? TREADMILL_TELEMETRY_REQUEST : CARDIO_STATUS_REQUEST
  let timeout: number | undefined
  try {
    await Promise.race([Promise.all([client.send(status), reply]), new Promise<never>((_, reject) => {
      timeout = window.setTimeout(() => reject(new Error('器械未响应私有协议')), 3500)
    })])
  } catch (error) {
    client.dispose()
    throw error
  } finally { window.clearTimeout(timeout) }
  let pending = false
  let data = true
  const poll = window.setInterval(async () => {
    if (pending || !server.connected) return
    pending = true
    try { await client.send(!treadmill && data ? CARDIO_DATA_REQUEST : status); data = !data }
    catch { /* Disconnect events handle loss of the transport. */ }
    finally { pending = false }
  }, 500)
  return {
    control(action: 'start' | 'resume' | 'stop' | 'pause') {
      return client.send(treadmill ? privateTreadmillControl(action) : privateCardioControl(action))
    },
    dispose() { window.clearInterval(poll); client.dispose() },
  }
}
