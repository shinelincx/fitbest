import type { BleCharacteristic } from '../platform/ble'
import type { TreadmillRange } from './privateTreadmill'

export function parseFtmsTreadmillRange(bytes: Uint8Array | undefined, field: 'speed' | 'incline' | 'resistance'): TreadmillRange | undefined {
  if (!bytes || bytes.byteLength < 6) return
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const scale = field === 'speed' ? 100 : 10
  const min = (field === 'speed' ? view.getUint16(0, true) : view.getInt16(0, true)) / scale
  const max = (field === 'speed' ? view.getUint16(2, true) : view.getInt16(2, true)) / scale
  const step = view.getUint16(4, true) / scale
  if (min < max && step > 0 && step <= max - min + 1e-6) return { min, max, step }
}

interface ControlOperation {
  stopping: boolean
  receive?: (bytes: Uint8Array) => void
  reject?: (error: Error) => void
}

// One indication subscription per control point. A pause/stop takes ownership
// immediately, so a delayed adjustment cannot unsubscribe its replacement.
const activeControls = new WeakMap<BleCharacteristic, {
  owner: ControlOperation
  ready?: Promise<() => void>
}>()

export async function sendFtmsControl(control: BleCharacteristic, commands: number[][], canSend?: () => boolean): Promise<void> {
  if (!control.writeWithResponse) throw new Error('FTMS control write unavailable')
  const operation: ControlOperation = { stopping: commands[0]?.[0] === 0x08 }
  let channel = activeControls.get(control)
  if (channel) {
    if (!operation.stopping || channel.owner.stopping) throw new Error('FTMS control busy')
    channel.owner.reject?.(new Error('FTMS command interrupted by stop'))
    channel.owner = operation
  } else {
    channel = { owner: operation }
    activeControls.set(control, channel)
  }
  let unsubscribe: (() => void) | undefined
  try {
    channel.ready ??= control.startNotifications(
      bytes => channel.owner.receive?.(bytes),
      error => channel.owner.reject?.(error),
    )
    unsubscribe = await channel.ready
    for (const command of commands) {
      if (channel.owner !== operation || canSend?.() === false) throw new Error('FTMS command cancelled')
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const response = new Promise<void>((resolve, reject) => {
          timer = setTimeout(() => reject(new Error('FTMS control response timed out')), 3000)
          operation.reject = reject
          operation.receive = (bytes) => {
            if (bytes.length < 3 || bytes[0] !== 0x80 || bytes[1] !== command[0]) return
            if (bytes[2] === 0x01) resolve()
            else reject(new Error(`FTMS control rejected: ${bytes[2]}`))
          }
        })
        await Promise.all([response, control.writeWithResponse(new Uint8Array(command))])
        if (channel.owner !== operation) throw new Error('FTMS command interrupted by stop')
      } finally {
        clearTimeout(timer)
        operation.receive = undefined
        operation.reject = undefined
      }
    }
  } finally {
    if (channel.owner === operation) {
      activeControls.delete(control)
      if (unsubscribe) {
        unsubscribe()
        await control.stopNotifications().catch(() => undefined)
      }
    }
  }
}
