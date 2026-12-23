import { flushMachineSessions } from '../src/api'
import { getAccessUserId } from '../src/api/client'
import { getLocalGuestAccount, getSessionUser, isCloudAuthed, restoreSharedSession } from '../src/utils/auth'

// Expo SecureStore and SQLite may be restored independently by the OS.
// Do not initialize a guest over a valid token while the matching profile loads.
export async function initializeSession() {
  let user = getSessionUser()
  if (!user && getAccessUserId()) {
    await restoreSharedSession()
    user = getSessionUser()
    if (!user && getAccessUserId()) throw new Error('登录资料尚未恢复')
  }
  if (!user) user = getLocalGuestAccount()
  if (isCloudAuthed()) void flushMachineSessions().catch(() => undefined)
  return user
}
