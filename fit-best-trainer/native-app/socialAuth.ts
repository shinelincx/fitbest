import { applicationId } from 'expo-application'
import { Platform, TurboModuleRegistry, type TurboModule } from 'react-native'
import { expo } from './app.json'
import { appleSdk, googleSdk } from './socialSdk'

export type Provider = 'google' | 'apple'
interface AndroidGoogle extends TurboModule {
  signIn(clientId: string, nonce: string): Promise<string>
}
const webClientId = '1038630427628-mhrseqs8f16lds9ao5qlv73m1oafpe95.apps.googleusercontent.com'
const scheme = expo.ios.infoPlist.CFBundleURLTypes.find(item => item.CFBundleURLName === applicationId)?.CFBundleURLSchemes[0]
const iosClientId = scheme?.split('.').reverse().join('.')

export async function availableProviders(): Promise<Provider[]> {
  const providers: Provider[] = []
  const supported = Platform.OS === 'ios' ? !!iosClientId : Platform.OS === 'android' && applicationId === expo.android.package
  if (!supported) return providers
  // Older Metro clients cannot load the SDK's enforcing native import.
  if (TurboModuleRegistry.get(Platform.OS === 'android' ? 'FitBestGoogle' : 'RNGoogleSignin')) providers.push('google')
  if (Platform.OS === 'ios') {
    const apple = appleSdk()
    if (await apple.isAvailableAsync().catch(() => false)) providers.push('apple')
  }
  return providers
}

function googleFailure(stage: string, code: unknown) {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    const safeCode = /^(?:-?\d{1,6}|PLAY_SERVICES_NOT_AVAILABLE|SIGN_IN_REQUIRED|IN_PROGRESS|MISSING_TOKEN|NO_CREDENTIAL|GOOGLE_FAILED|NOT_READY|DEVELOPER_ERROR)$/.test(String(code))
    console.info('[FitBest Google]', stage, safeCode ? String(code) : 'UNKNOWN')
  }
  if (String(code) === '10' || code === 'DEVELOPER_ERROR') return 'configuration' as const
  return 'failed' as const
}

export async function authorizeSocial(provider: Provider, nonce?: string) {
  let stage = 'sdk'
  try {
    if (provider === 'apple') {
      const apple = appleSdk()
      if (!nonce) return 'failed' as const
      const credential = await apple.signInAsync({ nonce, requestedScopes: [apple.AppleAuthenticationScope.FULL_NAME, apple.AppleAuthenticationScope.EMAIL] })
      if (!credential.identityToken) return 'failed' as const
      let nickname: string | undefined
      if (credential.fullName?.givenName || credential.fullName?.familyName) {
        try {
          nickname = apple.formatFullName(credential.fullName).replace(/\s+/g, ' ').trim()
        } catch {
          // Name formatting must not prevent a valid sign-in.
        }
      }
      return { idToken: credential.identityToken, nickname }
    }
    if (!nonce) return 'failed' as const
    if (Platform.OS === 'android') {
      stage = 'credential'
      const bridge = TurboModuleRegistry.get<AndroidGoogle>('FitBestGoogle')
      if (!bridge) return googleFailure(stage, 'NOT_READY')
      const idToken = await bridge.signIn(webClientId, nonce)
      return idToken ? { idToken } : googleFailure(stage, 'MISSING_TOKEN')
    }
    const { GoogleSignin } = googleSdk()
    stage = 'configure'
    GoogleSignin.configure({ webClientId, iosClientId: Platform.OS === 'ios' ? iosClientId : undefined })
    stage = 'signIn'
    // The iOS prebuild adapter forwards this additional native option.
    const options = { nonce, loginHint: undefined }
    const result = await GoogleSignin.signIn(options)
    if (result.type === 'cancelled') return 'cancelled' as const
    if (!result.data.idToken) return googleFailure('token', 'MISSING_TOKEN')
    return { idToken: result.data.idToken }
  } catch (error) {
    const code = (error as { code?: string } | null)?.code
    if (code === 'ERR_REQUEST_CANCELED') return 'cancelled' as const
    return provider === 'google' ? googleFailure(stage, code) : 'failed' as const
  }
}
