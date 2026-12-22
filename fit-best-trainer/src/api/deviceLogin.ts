import { request } from './client'

export interface DeviceLoginPreview {
  deviceName: string | null
}

export function parseDeviceLoginQr(raw: string): { scanId: string | null } | null {
  if (!raw.trimStart().startsWith('{')) return null
  try {
    const payload = JSON.parse(raw)
    if (payload?.type !== 'fitbest.device-login') return null
    const { version, scanId } = payload
    return { scanId: version === 1 && typeof scanId === 'string' && /^[a-f0-9]{32}$/.test(scanId) ? scanId : null }
  } catch {
    return null
  }
}


export function submitDeviceLogin(operation: 'inspect' | 'confirm', scanId: string, userId: string, signal: AbortSignal) {
  return request<DeviceLoginPreview>(`/auth/device-login/${operation}`, {
    method: 'POST', body: { scanId }, userId, signal,
  })
}

export function formatDeviceLoginName(name?: string | null): string {
  return name?.trim().replace(/\s*·\s*[a-f\d]{32}$/i, '').trim() ?? ''
}