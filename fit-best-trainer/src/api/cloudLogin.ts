import { getRefreshToken, request } from './client'

export interface LoginTokens {
  accessToken: string
  refreshToken: string
}

export type CodeDelivery = { devCode?: string; cooldown?: number; expiresIn?: number }
export type CodeChannel = 'sms' | 'email'
export type CodeScene = 'login' | 'bind'

function codeTarget(channel: CodeChannel, entry: string) {
  return channel === 'sms' ? { phone: entry.trim() } : { email: entry.trim().toLowerCase() }
}

export function sendCloudCode(channel: CodeChannel, entry: string, scene: CodeScene) {
  return request<CodeDelivery & { sent: boolean }>(`/auth/${channel}/send`, {
    method: 'POST',
    body: { ...codeTarget(channel, entry), scene },
    noRefresh: true,
  })
}

export function codeLogin<T extends LoginTokens>(
  channel: CodeChannel, entry: string, code: string, device: string, existingOnly?: boolean,
) {
  return request<T>(`/auth/${channel}/login`, {
    method: 'POST',
    body: { ...codeTarget(channel, entry), code: code.trim(), device, existingOnly },
    noRefresh: true,
  })
}

export function passwordLogin<T extends LoginTokens>(account: string, password: string, device: string) {
  return request<T>('/auth/password/login', {
    method: 'POST',
    body: { account: account.trim(), password, device },
    noRefresh: true,
  })
}

export function wechatAppLogin<T extends LoginTokens>(code: string, device: string) {
  return request<T | { needBindPhone: true; bindTicket: string }>('/auth/wechat/login', {
    method: 'POST',
    body: { code, client: 'app', device },
    noRefresh: true,
  })
}

export function wechatPhoneLogin<T extends LoginTokens>(bindTicket: string, phone: string, code: string, device: string) {
  return request<T>('/auth/wechat/phone', {
    method: 'POST',
    body: { bindTicket, phone, code, device },
    noRefresh: true,
  })
}

export function revokeCloudSession(userId: string) {
  const refreshToken = getRefreshToken()
  return request('/auth/logout', { method: 'POST', body: refreshToken ? { refreshToken } : {}, userId })
}
