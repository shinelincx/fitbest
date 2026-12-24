import type { DeviceMetrics } from './ftms'

export interface TreadmillStart {
  report: (frame: DeviceMetrics) => void
  cancel: () => void
}

// A successful write alone does not mean the belt is moving. Listen only to new
// telemetry on this connection, including a frame delivered before the write resolves.
export async function confirmTreadmillStart(
  connection: { starting?: TreadmillStart },
  send: () => Promise<void>,
  onCountdown?: (seconds: number) => void,
  signal?: AbortSignal,
) {
  if (connection.starting || signal?.aborted) throw new Error('Treadmill start unavailable')
  let countdown: number | undefined
  let pending!: TreadmillStart
  const confirmed = new Promise<void>((resolve, reject) => {
    let written = false
    let active = false
    pending = {
      report(frame) {
        if (frame.privateTreadmillActive) {
          active = true
          if (written) resolve()
          return
        }
        const next = frame.privateTreadmillCountdown
        if (next !== undefined && (countdown === undefined || next < countdown)) {
          countdown = next
          onCountdown?.(next)
        } else if (next === undefined && countdown === 1) {
          countdown = 0
          onCountdown?.(0)
        }
      },
      cancel: () => reject(new Error('Treadmill start unconfirmed')),
    }
    connection.starting = pending
    void send().then(() => {
      written = true
      if (active) resolve()
    }, reject)
  })
  const timer = setTimeout(pending.cancel, 15_000)
  signal?.addEventListener('abort', pending.cancel)
  try {
    await confirmed
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', pending.cancel)
    delete connection.starting
  }
}
