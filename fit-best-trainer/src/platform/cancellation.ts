export function isCancellation(error: unknown): boolean {
  if (!error) return false
  const value = error as { name?: string; code?: string; message?: string }
  const code = `${value.code ?? ''} ${value.message ?? ''}`
  return value.name === 'AbortError' || /cancel|dismiss|取消/i.test(code)
}
