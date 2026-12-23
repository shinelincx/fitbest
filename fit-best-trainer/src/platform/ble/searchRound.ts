import type { BluetoothSearchRequest } from './searchRequest'
import type { BleDeviceRef } from './types'

interface SearchRound {
  request: BluetoothSearchRequest
  transport: {
    startScan: (services: string[], onDevice: (device: BleDeviceRef, services: string[]) => void,
      onError: (error: Error) => void, allowDuplicates: boolean) => Promise<void>
    stopScan: () => Promise<void>
  }
  previous: Promise<void>
  showAll: boolean
  interacting: () => boolean
  onDevices: (devices: BleDeviceRef[]) => void
  onTimeout: () => void
  onClosing?: () => Promise<void>
}

// One round owns the scanner until stopScan settles, including during permission prompts.
export function startSearchRound({ request, transport, previous, showAll, interacting, onDevices, onTimeout, onClosing }: SearchRound) {
  const found = new Map<string, BleDeviceRef>()
  let closed = false
  let changed = false
  let scan: Promise<void> | undefined
  let ending: Promise<void> | undefined
  let hint: ReturnType<typeof setTimeout> | undefined

  function publish() {
    if (closed || !changed || interacting()) return
    changed = false
    onDevices([...found.values()].sort((a, b) => (b.rssi ?? -Infinity) - (a.rssi ?? -Infinity)))
  }

  function stop() {
    if (!ending) {
      clearTimeout(start)
      clearTimeout(hint)
      clearInterval(update)
      ending = previous.then(() => scan).catch(() => undefined)
        .then(() => transport.stopScan()).catch(() => undefined)
    }
    return ending
  }

  async function finish(device: BleDeviceRef | null, error?: unknown) {
    if (closed) return
    closed = true
    const stopping = stop()
    if (onClosing) {
      try {
        await onClosing()
      } catch {
        // An interrupted transition must not leave the picker request pending.
      }
    }
    await stopping
    request.finish(device, error)
  }

  function receive(device: BleDeviceRef, services: string[]) {
    if (closed || ending || (!showAll && !request.matches(device, services))) return
    if (request.autoSelect) return finish(device)
    const first = !found.size
    found.set(device.id, device)
    changed = true
    if (first) publish()
  }

  const update = setInterval(publish, 3000)
  const start = setTimeout(async () => {
    await previous
    if (closed) return
    try {
      scan = transport.startScan([], receive, error => { if (!ending) finish(null, error) }, !request.autoSelect)
      await scan
      if (closed) return
      hint = setTimeout(() => {
        if (request.autoSelect) return finish(null)
        if (request.quickStart && !found.size) void stop()
        onTimeout()
      }, request.quickStart ? 8000 : 30_000)
    } catch (error) {
      finish(null, error)
    }
  }, 0)

  return {
    finish,
    dispose() {
      closed = true
      return stop()
    },
  }
}
