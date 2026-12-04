import type { ControlField } from './DeviceContext'
import { ThinkFitConsole } from '../../../fit-best-trainer/src/ble/thinkfit'
import { parsePrivateTreadmillLimits, privateTreadmillSetTargets, TREADMILL_SPEED_RANGE_REQUEST, TREADMILL_INCLINE_RANGE_REQUEST, type TreadmillLimits, type TreadmillRange, parsePrivateTreadmillData, privateTreadmillControl, selectPrivateTreadmillCharacteristics, TREADMILL_TELEMETRY_REQUEST } from '../../../fit-best-trainer/src/ble/privateTreadmill'
import { CARDIO_LIMIT_REQUEST, privateCardioResistance, CARDIO_STATUS_REQUEST, CARDIO_DATA_REQUEST, parsePrivateCardioPacket, privateCardioControl } from '../../../fit-best-trainer/src/ble/privateCardio'
import type { DeviceMetrics } from '../../../race-trainer-shared/ftms'

export async function connectPrivate(server: BluetoothRemoteGATTServer, treadmill: boolean, receive: (metrics: DeviceMetrics) => void, range?: (field: ControlField, value: TreadmillRange) => void) {
  const service = await server.getPrimaryService(0xfff0)
  const chars = await service.getCharacteristics()
  const pair = selectPrivateTreadmillCharacteristics(chars)
  const rx = chars.find(c => c.uuid === pair?.notify.uuid)
  const tx = chars.find(c => c.uuid === pair?.write.uuid)
  if (!rx || !tx) throw new Error('器械缺少私有协议读写通道')
  const limits: TreadmillLimits = {}
  let speed: number | undefined
  let incline: number | undefined
  let speedReportedAt = 0
  let resistanceMax = 0
  let confirm = () => {}
  const reply = new Promise<void>(resolve => { confirm = resolve })
  let withResponse = tx.properties.write && !tx.properties.writeWithoutResponse
  const client = new ThinkFitConsole({
    async subscribe(listener) {
      function notify() {
        const value = rx!.value
        if (!value) return
        const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        listener(bytes)
        const packet = treadmill ? null : parsePrivateCardioPacket(bytes)
        const metrics = treadmill ? parsePrivateTreadmillData(bytes) : packet?.metrics
        if (treadmill) {
          Object.assign(limits, parsePrivateTreadmillLimits(bytes))
          if (metrics?.speed !== undefined) {
            speed = metrics.speed
            incline = metrics.incline
            speedReportedAt = bytes[2] === 0x03 ? Date.now() : 0
          }
          if (limits.incline && limits.speed && bytes[1] === 0x50) {
            range?.('speed', { ...limits.speed, step: 0.1 })
            range?.('incline', { ...limits.incline, step: 1 })
          }
        } else if (packet?.maxResistance && resistanceMax !== packet.maxResistance) {
          resistanceMax = packet.maxResistance
          range?.('resistance', { min: 0, max: resistanceMax, step: 1 })
        }
        if (packet) confirm()
        if (metrics) receive(metrics)
      }
      await rx!.startNotifications()
      rx!.addEventListener('characteristicvaluechanged', notify)
      return () => rx!.removeEventListener('characteristicvaluechanged', notify)
    },
    async writeWithoutResponse(bytes) {
      if (!withResponse) {
        try { await tx.writeValueWithoutResponse(bytes); return }
        catch (error) {
          if (bytes !== TREADMILL_TELEMETRY_REQUEST || !tx.properties.write) throw error
          withResponse = true
        }
      }
      await tx.writeValueWithResponse(bytes)
    },
  })
  const status = treadmill ? TREADMILL_TELEMETRY_REQUEST : CARDIO_STATUS_REQUEST
  let timeout: number | undefined
  try {
    await Promise.race([Promise.all([client.send(status), treadmill ? Promise.resolve() : reply]), new Promise<never>((_, reject) => {
      timeout = window.setTimeout(() => reject(new Error('器械未响应私有协议')), 3500)
    })])
  } catch (error) {
    client.dispose()
    throw error
  } finally { window.clearTimeout(timeout) }
  let pending = false
  let data = true
  let tick = 0
  const poll = window.setInterval(async () => {
    if (pending || !server.connected) return
    pending = true
    try {
      tick++
      let request = !treadmill && data ? CARDIO_DATA_REQUEST : status
      if (treadmill && !limits.speed && tick % 8 === 3) request = TREADMILL_SPEED_RANGE_REQUEST
      if (treadmill && !limits.incline && tick % 8 === 5) request = TREADMILL_INCLINE_RANGE_REQUEST
      if (!treadmill && !resistanceMax && tick % 8 === 3) request = CARDIO_LIMIT_REQUEST
      await client.send(request)
      data = !data
    }
    catch { /* Disconnect events handle loss of the transport. */ }
    finally { pending = false }
  }, 250)
  return {
    adjust(field: ControlField, value: number) {
      if (!treadmill) return client.send(privateCardioResistance(value))
      if (Date.now() - speedReportedAt > 2000 || speed === undefined || incline === undefined || !limits.incline || incline < limits.incline.min || incline > limits.incline.max || !limits.speed || speed < limits.speed.min || speed > limits.speed.max) throw new Error('请等待跑步机上报当前运行速度')
      return client.send(privateTreadmillSetTargets(field === 'speed' ? value : speed, field === 'incline' ? value : incline!))
    },
    control(action: 'start' | 'resume' | 'stop' | 'pause') {
      return client.send(treadmill ? privateTreadmillControl(action) : privateCardioControl(action))
    },
    dispose() { window.clearInterval(poll); client.dispose() },
  }
}
