import { beforeEach, expect, it, vi } from 'vitest'

const sdk = vi.hoisted(() => ({
  platform: { OS: 'android' },
  app: { applicationId: 'com.fitbest.www' },
  configure: vi.fn(), signIn: vi.fn(), signInAsync: vi.fn(),
}))
vi.mock('expo-application', () => sdk.app)
vi.mock('react-native', () => ({ Platform: sdk.platform, TurboModuleRegistry: { get: () => ({}) } }))
vi.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: { ...sdk, hasPlayServices: async () => true },
}))
vi.mock('expo-apple-authentication', () => ({ isAvailableAsync: async () => true, signInAsync: sdk.signInAsync }))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  sdk.platform.OS = 'android'
  sdk.app.applicationId = 'com.fitbest.www'
})

it('offers Google on Android and requires an ID token', async () => {
  const auth = await import('../native-app/socialAuth')
  expect(await auth.availableProviders()).toEqual(['google'])
  sdk.signIn.mockResolvedValueOnce({ type: 'cancelled' }).mockResolvedValueOnce({ type: 'success', data: { idToken: null } })
  expect(await auth.authorizeSocial('google')).toBe('cancelled')
  expect(await auth.authorizeSocial('google')).toBe('failed')
})

it.each([['com.testnow.www', '8v8e59fcc5'], ['com.fitbest.www', 'fv303i12kn']])('selects the iOS client for %s', async (bundle, prefix) => {
  sdk.platform.OS = 'ios'
  sdk.app.applicationId = bundle
  const auth = await import('../native-app/socialAuth')
  expect(await auth.availableProviders()).toEqual(['google', 'apple'])
  sdk.signIn.mockResolvedValueOnce({ type: 'success', data: { idToken: 'sample' } })
  expect(await auth.authorizeSocial('google')).toBe('authorized')
  expect(sdk.configure).toHaveBeenCalledWith(expect.objectContaining({ iosClientId: expect.stringContaining(prefix) }))
  sdk.signInAsync.mockRejectedValueOnce({ code: 'ERR_REQUEST_CANCELED' }).mockResolvedValueOnce({ identityToken: 'sample' })
  expect(await auth.authorizeSocial('apple')).toBe('cancelled')
  expect(await auth.authorizeSocial('apple')).toBe('authorized')
})
