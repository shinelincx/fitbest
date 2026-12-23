import { decodeShare } from '../src/utils/sharePayload'

export type ShareLink = { id: string; token: string }

// The Web app uses a hash router. Accept only the public card path, never a
// redirect or an arbitrary command supplied by a QR code or another app.
export function parseShareLink(raw: string): ShareLink | undefined {
  if (raw.length > 1_050_000) return
  const value = raw.trim()
  const match = /^(?:https:\/\/cloud\.thinkfiter\.com\/fitbest\/(?:HD\/)?#\/s\/|fitbest:\/\/s\/)([^?#/]{1,800})\?d=([\w-]+)$/.exec(value)
  if (!match) return
  try {
    const id = decodeURIComponent(match[1])
    const token = match[2]
    if (decodeShare(token)?.id === id) return { id, token }
  } catch {
    // Invalid percent escapes in the supplied record identifier.
  }
}
