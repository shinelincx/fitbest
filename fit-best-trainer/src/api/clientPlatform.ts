import { Capacitor, CapacitorHttp } from '@capacitor/core'

const native = Capacitor.isNativePlatform()
export const apiBase = (import.meta.env.VITE_API_BASE as string | undefined)?.trim() ||
  (native ? 'https://cloud.thinkfiter.com/fit-best/api/v1' : '/fit-best/api/v1')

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

export async function fetchApi(url: string, options: RequestInit): Promise<Response> {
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
export const sessionTokens = {
  get: (key: string) => localStorage.getItem(key),
  set: (key: string, value: string) => localStorage.setItem(key, value),
  remove: (key: string) => localStorage.removeItem(key),
}

export function apiLocation() {
  return window.location.href
}

export function notifySessionCleared(event: string) {
  window.dispatchEvent(new Event(event))
}
