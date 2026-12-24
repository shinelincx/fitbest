import { flushMachineSessions } from '../src/api'
import { getAccessUserId } from '../src/api/client'
import { isCloudAuthed, restoreSharedSession } from '../src/utils/auth'

// A cached profile (including a legacy guest) is never an authorization signal.
export function authenticatedOwner() {
  const id = getAccessUserId()
  return id && id !== 'guest' && isCloudAuthed() ? id : null
}

export async function initializeSession() {
  const id = getAccessUserId()
  if (!id || id === 'guest') return null
  // Check /me before mounting business screens. The API client handles refresh.
  // SecureStore and the profile database may have been restored separately.
  try {
    const user = await restoreSharedSession()
    if (getAccessUserId() !== id || user?.id !== id || authenticatedOwner() !== id) return null
    void flushMachineSessions().catch(() => undefined)
    return user
  } catch (error) {
    if (getAccessUserId() !== id || (error && typeof error === 'object' && 'code' in error && error.code === 401)) return null
    throw error
  }
}
