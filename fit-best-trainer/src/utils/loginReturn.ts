export const CM_REPORT_IMPORT_PATH = '/profile/body-measurements/import'

const destinations = new Set([
  '/profile', '/profile/edit', '/profile/goals', '/profile/settings',
  '/profile/identities', '/profile/security', '/profile/data', '/profile/body-measurements', '/profile/door-access',
  '/profile/door-access/card', '/profile/door-access/face', '/profile/door-access/status',
  '/profile/messages', '/profile/fitness', '/profile/store-reservations', '/profile/store-lockers', '/profile/membership',
  CM_REPORT_IMPORT_PATH,
])

const accountDetail = /^\/profile\/(?:body-measurements|messages)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function loginReturn(value: unknown): string {
  return typeof value === 'string' && (destinations.has(value) || accountDetail.test(value)) ? value : '/profile'
}
