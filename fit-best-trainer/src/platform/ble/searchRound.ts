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
  onHeartAttempt?: (device: BleDeviceRef, failed: boolean) => void
  onClosing?: () => Promise<void>
  isForeground?: () => boolean
}

// One round owns the scanner until stopScan settles, including during permission prompts.
export function startSearchRound({ request, transport, previous, showAll, interacting, onDevices, onTimeout, onHeartAttempt, onClosing, isForeground }: SearchRound) {
  const found = new Map<string, BleDeviceRef>()
  let closed = false
  let disposed = false
  let changed = false
  let starting = false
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
    const connect = device && request.heartRate && onHeartAttempt ? request.connectHeart : undefined
    if (device && connect) onHeartAttempt?.(device, false)
    const stopping = stop()
    if (onClosing) {
      try {
        await onClosing()
      } catch {
        // An interrupted transition must not leave the picker request pending.
      }
    }
    await stopping
    if (device && connect) {
      if (disposed) return
      try {
        await connect(device)
      } catch {
        if (disposed) return
        // The scanner is stopped, but the same results can be selected again.
        closed = false
        onHeartAttempt?.(device, true)
        return
      }
    }
    request.finish(device, error)
  }

  function receive(device: BleDeviceRef, services: string[]) {
    if (closed || ending || isForeground?.() === false || request.isInUse?.(device)) return
    const current = found.get(device.id)
    const next = {
      ...device,
      name: device.name || device.localName || current?.name,
      localName: device.localName || current?.localName,
      rssi: device.rssi ?? current?.rssi,
    }
    if (!showAll && !request.matches(next, services)) return
    if (request.autoSelect) return finish(next)
    if (current && current.name === next.name && current.localName === next.localName && current.rssi === next.rssi) return
    const first = !found.size
    found.set(device.id, next)
    changed = true
    if (first) publish()
  }

  const update = setInterval(publish, 3000)
  const start = setTimeout(async () => {
    await previous
    if (closed) return
    try {
      starting = true
      scan = transport.startScan([], receive, error => { if (!ending) finish(null, error) }, !request.autoSelect)
      await scan
      if (closed) return
      if (isForeground?.() === false) return finish(null)
      hint = setTimeout(() => {
        if (request.autoSelect) return finish(null)
        // Like the original machine picker, keep receiving late advertisements while the hint is visible.
        if (request.heartRate && !found.size) void stop()
        onTimeout()
      }, request.quickStart || request.heartRate ? 8000 : 30_000)
    } catch (error) {
      finish(null, error)
    } finally {
      starting = false
    }
  }, 0)

  return {
    finish,
    background() {
      // Android's runtime permission Activity temporarily pauses the app. Check again on return.
      if (starting) return
      void finish(null)
    },
    dispose() {
      disposed = true
      closed = true
      return stop()
    },
  }
}
