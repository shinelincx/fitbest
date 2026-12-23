import { beforeEach, expect, it, vi } from 'vitest'
import { initializeSession } from '../native-app/session'

const account = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  restoreSharedSession: vi.fn(),
  getLocalGuestAccount: vi.fn(),
  isCloudAuthed: vi.fn(),
  getAccessUserId: vi.fn(),
  flushMachineSessions: vi.fn(),
}))
vi.mock('../src/api', () => account)
vi.mock('../src/api/client', () => account)
vi.mock('../src/utils/auth', () => account)
beforeEach(() => {
  vi.resetAllMocks()
  account.getLocalGuestAccount.mockReturnValue({ id: 'guest' })
  account.flushMachineSessions.mockResolvedValue(undefined)
})

it('creates a guest only when no local account or token exists', async () => {
  expect(await initializeSession()).toEqual({ id: 'guest' })
  expect(account.restoreSharedSession).not.toHaveBeenCalled()
  expect(account.flushMachineSessions).not.toHaveBeenCalled()
})

it('restores an independently retained token before running the upload queue', async () => {
  account.getAccessUserId.mockReturnValue('user1')
  account.restoreSharedSession.mockImplementation(async () => {
    account.getSessionUser.mockReturnValue({ id: 'user1' })
    account.isCloudAuthed.mockReturnValue(true)
  })
  expect(await initializeSession()).toEqual({ id: 'user1' })
  expect(account.flushMachineSessions).toHaveBeenCalledOnce()
  expect(account.getLocalGuestAccount).not.toHaveBeenCalled()
})

it('keeps the offline account and its unsent records isolated when login expires', async () => {
  account.getSessionUser.mockReturnValue({ id: 'old' })
  expect(await initializeSession()).toEqual({ id: 'old' })
  expect(account.getLocalGuestAccount).not.toHaveBeenCalled()
  expect(account.flushMachineSessions).not.toHaveBeenCalled()
})

it('does not fall back to a different user when restoration is unavailable', async () => {
  account.getAccessUserId.mockReturnValue('user1')
  account.restoreSharedSession.mockRejectedValueOnce(new Error('offline'))
  await expect(initializeSession()).rejects.toThrow('offline')
  await expect(initializeSession()).rejects.toThrow('登录资料尚未恢复')
  expect(account.getLocalGuestAccount).not.toHaveBeenCalled()
  expect(account.flushMachineSessions).not.toHaveBeenCalled()
})
