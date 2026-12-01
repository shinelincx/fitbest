import { getAccessUserId, SESSION_TOKEN_EVENT } from '../api/client'
import { getSessionUser, isCloudAccount } from '../utils/auth'

function identity() {
  const profile = getSessionUser()
  const cloudId = getAccessUserId() || (isCloudAccount() ? profile?.id : null)
  const id = cloudId || profile?.id || 'guest'
  return { id, cloudId, name: profile?.nickname || '' }
}

export const owner = identity()
export const stateKey = `fitbest:openfit:${owner.id}`
export const guestKey = 'fitbest:openfit:guest'

function checkOwner() {
  if (identity().id !== owner.id) location.reload()
}

window.addEventListener('storage', event => {
  if (!event.key || ['fitbest:session', 'fitbest:access', 'fitbest:cloud-account'].includes(event.key)) checkOwner()
})
window.addEventListener(SESSION_TOKEN_EVENT, checkOwner)
window.addEventListener('pageshow', checkOwner)
