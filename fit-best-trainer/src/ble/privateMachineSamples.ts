import type { DeviceMetrics } from './ftms'
import { decodeFrame } from './thinkfit'

// Independent samples: receiving a status packet must not make merged counters
// look fresh. Each valid notification creates a new object, even at zero.
export interface PrivateMachineSamples {
  statusSample?: { state: 'running' | 'paused' | 'stopped' }
  counterSample?: { metrics: DeviceMetrics }
}

// Only use explicit equipment reports. A write echo or a successful command
// does not establish the current state, nor does a countdown frame.
export function privateMachineSamples(
  bytes: Uint8Array,
  treadmill: boolean,
  metrics?: DeviceMetrics | null,
): PrivateMachineSamples | undefined {
  const frame = decodeFrame(bytes)
  if (!frame) return
  if (treadmill) {
    if (frame.cmd !== 0x51) return
    if ((frame.sub === 0 || frame.sub === 1) && (bytes.length === 5 || bytes.length === 17)) {
      return { statusSample: { state: 'stopped' } }
    }
    if (bytes.length !== 17 || !metrics) return
    if (frame.sub !== 3 && frame.sub !== 4 && frame.sub !== 0x0a) return
    return {
      statusSample: { state: frame.sub === 3 ? 'running' : 'paused' },
      counterSample: { metrics },
    }
  }
  // NewAiFitbest motion.vue treats 42/00 as terminal. 42/02 and 42/03
  // both carry instantaneous values and do not distinguish pause reliably.
  if (frame.cmd === 0x42 && frame.sub === 0 && (bytes.length === 5 || bytes.length === 13)) {
    return { statusSample: { state: 'stopped' } }
  }
  if (frame.cmd === 0x43 && frame.sub === 1 && bytes.length === 13 && metrics) {
    return { counterSample: { metrics } }
  }
}
