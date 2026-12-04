/**
 * FITBEST 后端 API 客户端 —— fetch 薄封装（参照 hyrox-trainer 实现，token 键一致实现同域 SSO）
 * baseURL 与管理后台一致：/fit-best/api/v1（绝对路径，绕过 Vite base）
 *
 * 响应约定（与后端契约）：
 *   成功 → 直接返回业务数据（无 envelope）
 *   失败 → HTTP 4xx/5xx + { code: number, message: string }
 *
 * 鉴权：
 *   - Access Token 放 Authorization: Bearer <token>
 *   - Access 过期（401）时，自动用 refresh 静默刷新一次再重试
 *   - Refresh 也过期 → 清 token（调用方回落游客/重新登录）
 */

import { Capacitor, CapacitorHttp } from '@capacitor/core'

const native = Capacitor.isNativePlatform()
const BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.trim() ||
  (native ? 'https://cloud.thinkfiter.com/fit-best/api/v1' : '/fit-best/api/v1')

/** 通过请求实际使用的 baseURL 确定当前环境，避免原生 WebView 自身域名参与校验。 */
export function getHttpsApiOrigin(): string | undefined {
  try {
    const url = new URL(BASE, window.location.href)
    if (url.protocol === 'https:' && !url.username && !url.password) return url.origin
  } catch {
    return undefined
  }
}

async function nativeMultipart(form: FormData) {
  return Promise.all(Array.from(form.entries(), async ([key, part]) => {
    if (typeof part === 'string') return { key, type: 'string', value: part }
    const value = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result).split(',')[1])
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(part)
    })
    return { key, type: 'base64File', value, fileName: part.name, contentType: part.type || 'application/octet-stream' }
  }))
}

async function fetchApi(url: string, options: RequestInit): Promise<Response> {
  if (!native || (options.body instanceof FormData && Capacitor.getPlatform() !== 'android')) return fetch(url, options)
  options.signal?.throwIfAborted()
  const form = options.body instanceof FormData ? options.body : null
  const response = await CapacitorHttp.request({
    url,
    method: options.method,
    headers: { ...options.headers as Record<string, string>, ...(form && { 'Content-Type': 'multipart/form-data' }) },
    ...(form && { dataType: 'formData' }),
    data: form ? await nativeMultipart(form) : typeof options.body === 'string' ? JSON.parse(options.body) : undefined,
    connectTimeout: 10_000,
    readTimeout: 10_000,
  })
  options.signal?.throwIfAborted()
  const body = [204, 205, 304].includes(response.status) ? null
    : typeof response.data === 'string' ? response.data : JSON.stringify(response.data)
  return new Response(body, { status: response.status })
}
const ACCESS_KEY = 'fitbest:access'
const REFRESH_KEY = 'fitbest:refresh'
export const SESSION_TOKEN_EVENT = 'fitbest:session-token'

export function getAccessToken(): string | null {
  try {
    return localStorage.getItem(ACCESS_KEY)
  } catch {
    return null
  }
}

export function setTokens(access: string, refresh: string) {
  try {
    localStorage.setItem(REFRESH_KEY, refresh)
    localStorage.setItem(ACCESS_KEY, access)
  } catch {
    // ignore
  }
}

export function clearTokens() {
  try {
    localStorage.removeItem(ACCESS_KEY)
    localStorage.removeItem(REFRESH_KEY)
    window.dispatchEvent(new Event(SESSION_TOKEN_EVENT))
  } catch {
    // ignore
  }
}

function tokenUserId(token: string | null): string | null {
  try {
    const payload = token?.split('.')[1]
    if (!payload) return null
    const { sub } = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    return typeof sub === 'string' && sub.length > 0 ? sub : null
  } catch {
    return null
  }
}

export function getAccessUserId(): string | null {
  return tokenUserId(getAccessToken())
}

export function hasAccessFor(userId: string): boolean {
  return getAccessUserId() === userId
}

let pendingRefresh: { refresh: string; result: Promise<string | null> } | undefined

async function doRefresh(access: string, refresh: string): Promise<string | null> {
  try {
    const res = await fetchApi(`${BASE}/auth/refresh`, {
      method: 'POST',
      signal: AbortSignal.timeout?.(10_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refresh }),
    })
    if (res.status === 401 || res.status === 403) return null
    if (!res.ok) throw new ApiError(res.status, '暂时无法刷新登录，请稍后重试')
    const data = await res.json()
    if (!data?.accessToken || tokenUserId(data.accessToken) !== tokenUserId(access)
      || getAccessToken() !== access || localStorage.getItem(REFRESH_KEY) !== refresh) return null
    setTokens(data.accessToken, data.refreshToken)
    return data.accessToken as string
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(0, '网络异常，登录状态已保留，请稍后重试')
  }
}

function refreshOnce(access: string, refresh: string): Promise<string | null> {
  if (pendingRefresh?.refresh === refresh) return pendingRefresh.result
  const result = doRefresh(access, refresh).finally(() => {
    if (pendingRefresh?.result === result) pendingRefresh = undefined
  })
  pendingRefresh = { refresh, result }
  return result
}

export class ApiError extends Error {
  code: number
  details?: unknown

  constructor(code: number, message: string, details?: unknown) {
    super(message)
    this.code = code
    this.details = details
  }
}

export interface RequestOptions {
  method?: string
  body?: unknown
  /** 额外请求头（如 Idempotency-Key） */
  headers?: Record<string, string>
  /** 跳过 401 自动刷新（登录类接口自身返回 401 时不应触发） */
  noRefresh?: boolean
  /** 队列任务只允许使用记录所属账号的凭证。 */
  userId?: string
  signal?: AbortSignal
  /** 请求方需要处理服务端返回的结构化业务错误时才保留错误响应。 */
  includeErrorDetails?: boolean
}

/** 发起 API 请求；失败抛 ApiError(code, message)，401 时自动刷新重试一次 */
export async function request<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const form = options.body instanceof FormData
  const doFetch = async (token: string | null): Promise<Response> =>
    fetchApi(`${BASE}${path}`, {
      method: options.method ?? 'GET',
      signal: options.signal,
      headers: {
        ...(options.body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
      body: form ? options.body as FormData : JSON.stringify(options.body),
    })

  const token = getAccessToken()
  if (options.userId !== undefined && tokenUserId(token) !== options.userId) {
    throw new ApiError(401, '登录账号已切换')
  }
  let res = await doFetch(token)

  if (res.status === 401 && !options.noRefresh && token) {
    const userId = tokenUserId(token)
    const refresh = localStorage.getItem(REFRESH_KEY)
    if (refresh && getAccessToken() === token) await refreshOnce(token, refresh)
    const next = getAccessToken()
    if (userId && next !== token && tokenUserId(next) === userId) {
      res = await doFetch(next)
    } else if (next === token && localStorage.getItem(REFRESH_KEY) === refresh) {
      clearTokens()
    }
  }

  if (!res.ok) {
    let message = `请求失败（${res.status}）`
    let details: unknown
    try {
      const data = (await res.json()) as { message?: string }
      if (data?.message) message = data.message
      if (options.includeErrorDetails) details = data
    } catch {
      // ignore
    }
    throw new ApiError(res.status, message, details)
  }

  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}
