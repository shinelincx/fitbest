import { beforeEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const sdk = vi.hoisted(() => ({
  platform: { OS: 'android' },
  app: { applicationId: 'com.fitbest.www' },
  configure: vi.fn(), signIn: vi.fn(), signInAsync: vi.fn(),
}))

it('iOS prebuild forwards nonce into the installed native SDK exactly once', () => {
  const require = createRequire(import.meta.url)
  const { bridgeNonce } = require('../native-app/withGoogleNonce.cjs')
  const pkg = require.resolve('@react-native-google-signin/google-signin/package.json')
  const source = readFileSync(join(dirname(pkg), 'ios/RNGoogleSignin.mm'), 'utf8')
  const patched = bridgeNonce(source)
  expect(patched).toContain('additionalScopes:scopes nonce:options[@"nonce"] completion:')
  expect(bridgeNonce(patched)).toBe(patched)
  expect(() => bridgeNonce('unrecognized SDK')).toThrow()
})
vi.mock('expo-application', () => sdk.app)
vi.mock('react-native', () => ({ Platform: sdk.platform, TurboModuleRegistry: { get: () => ({ signIn: sdk.signIn }) } }))
vi.mock('../native-app/socialSdk', () => ({
  googleSdk: () => ({ GoogleSignin: { ...sdk, hasPlayServices: async () => true } }),
  appleSdk: () => ({ AppleAuthenticationScope: { EMAIL: 0, FULL_NAME: 1 }, isAvailableAsync: async () => true, signInAsync: sdk.signInAsync }),
}))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  sdk.platform.OS = 'android'
  sdk.app.applicationId = 'com.fitbest.www'
})

it('offers Google on Android and requires an ID token', async () => {
  const auth = await import('../native-app/socialAuth')
  expect(await auth.availableProviders()).toEqual(['google'])
  sdk.signIn.mockRejectedValueOnce({ code: 'ERR_REQUEST_CANCELED' }).mockResolvedValueOnce('').mockResolvedValueOnce('token')
  expect(await auth.authorizeSocial('google', 'nonce')).toBe('cancelled')
  expect(await auth.authorizeSocial('google', 'nonce')).toBe('failed')
  expect(await auth.authorizeSocial('google', 'nonce')).toEqual({ idToken: 'token' })
  sdk.signIn.mockRejectedValueOnce({ code: 'DEVELOPER_ERROR' })
  expect(await auth.authorizeSocial('google', 'nonce')).toBe('configuration')
  expect(sdk.signIn).toHaveBeenCalledWith(expect.stringContaining('apps.googleusercontent.com'), 'nonce')
})

it.each([['com.testnow.www', '8v8e59fcc5'], ['com.fitbest.www', 'fv303i12kn']])('selects the iOS client for %s', async (bundle, prefix) => {
  sdk.platform.OS = 'ios'
  sdk.app.applicationId = bundle
  const auth = await import('../native-app/socialAuth')
  expect(await auth.availableProviders()).toEqual(['google', 'apple'])
  sdk.signIn.mockResolvedValueOnce({ type: 'success', data: { idToken: 'sample' } })
  expect(await auth.authorizeSocial('google', 'challenge-nonce')).toEqual({ idToken: 'sample' })
  expect(sdk.signIn).toHaveBeenCalledWith(expect.objectContaining({ nonce: 'challenge-nonce' }))
  expect(sdk.configure).toHaveBeenCalledWith(expect.objectContaining({ iosClientId: expect.stringContaining(prefix) }))
  sdk.signInAsync.mockRejectedValueOnce({ code: 'ERR_REQUEST_CANCELED' }).mockResolvedValueOnce({ identityToken: 'sample' })
  expect(await auth.authorizeSocial('apple', 'nonce')).toBe('cancelled')
  expect(await auth.authorizeSocial('apple', 'nonce')).toMatchObject({ idToken: 'sample' })
})
