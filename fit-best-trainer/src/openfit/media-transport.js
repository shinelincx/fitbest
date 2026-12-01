import { request } from '../api/client'
import { owner } from './owner.js'

const prefix = '/training-plan/media'
const chunkSize = 512 * 1024
const MB = 1024 * 1024

function base64(bytes) {
  let value = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    value += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(value)
}

async function send(path, options = {}) {
  if (!owner.cloudId) throw Object.assign(new Error('Sign in to sync media'), { status: 401 })
  try {
    return await request(prefix + path, { ...options, userId: owner.cloudId, signal: AbortSignal.timeout?.(30_000) })
  } catch (error) {
    error.status = error.code || undefined
    throw error
  }
}

const relative = path => path.slice('/api/media'.length)
export function fitbestMediaApi(path, options) {
  const { body, ...rest } = options || {}
  return send(relative(path), { ...rest, ...(body ? { body: JSON.parse(body) } : {}) })
}

export async function fitbestMediaUpload(path, blob, mime, { onProgress } = {}) {
  const url = relative(path)
  const header = await send(url, { method: 'PUT', body: { mime, size: blob.size } })
  if (header.complete) return { existed: true }
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, blob.size)
    const bytes = new Uint8Array(await blob.slice(offset, end).arrayBuffer())
    await send(url + '/' + offset / chunkSize, { method: 'PUT', body: { data: base64(bytes) } })
    onProgress?.(end, blob.size)
  }
  return send(url + '/complete', { method: 'POST' })
}

export async function fitbestMediaBlob(path, { expectSize } = {}) {
  const url = relative(path)
  const header = await send(url)
  if (!Number.isInteger(header.size) || header.size < 1 || header.size > 40 * MB
    || (expectSize != null && header.size !== expectSize)) throw new Error('Unexpected media size')
  const parts = []
  for (let offset = 0; offset < header.size; offset += chunkSize) {
    const part = await send(url + '/' + offset / chunkSize)
    const bytes = Uint8Array.from(atob(part.data), character => character.charCodeAt(0))
    if (bytes.length !== Math.min(chunkSize, header.size - offset)) throw new Error('Unexpected media part size')
    parts.push(bytes)
  }
  return new Blob(parts, { type: header.mime })
}
