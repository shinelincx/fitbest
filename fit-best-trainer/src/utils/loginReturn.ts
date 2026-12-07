export const CM_REPORT_IMPORT_PATH = '/profile/body-measurements/import'
export const STORE_RESERVATION_GYMS_PATH = '/profile/store-reservations?view=gyms'

const destinations = new Set([
  '/',
  '/profile', '/profile/edit', '/profile/goals', '/profile/settings',
  '/profile/identities', '/profile/security', '/profile/data', '/profile/body-measurements', '/profile/door-access',
  '/profile/door-access/card', '/profile/door-access/face', '/profile/door-access/status',
  '/profile/messages', '/profile/fitness', '/profile/store-reservations', '/profile/store-lockers', '/profile/membership',
  CM_REPORT_IMPORT_PATH,
  STORE_RESERVATION_GYMS_PATH,
])

const accountDetail = /^\/profile\/(?:body-measurements|messages)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const reportDraft = /^\/profile\/body-measurements\/import\?draft=[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export function loginReturn(value: unknown, search = ''): string {
  if (typeof value !== 'string') return '/'
  const path = value + search
  if (destinations.has(path) || reportDraft.test(path)) return path
  return typeof value === 'string' && (destinations.has(value) || accountDetail.test(value)) ? value : '/'
}

export function afterLoginPath(value: unknown): string {
  const path = loginReturn(value)
  return path === '/profile/security' || path === '/profile/settings' ? '/' : path
}
