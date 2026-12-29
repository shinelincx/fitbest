import { applicationId } from 'expo-application'
import { Platform, TurboModuleRegistry } from 'react-native'
import { expo } from './app.json'
import { appleSdk, googleSdk } from './socialSdk'

export type Provider = 'google' | 'apple'
const webClientId = '1038630427628-mhrseqs8f16lds9ao5qlv73m1oafpe95.apps.googleusercontent.com'
const scheme = expo.ios.infoPlist.CFBundleURLTypes.find(item => item.CFBundleURLName === applicationId)?.CFBundleURLSchemes[0]
const iosClientId = scheme?.split('.').reverse().join('.')

export async function availableProviders(): Promise<Provider[]> {
  const providers: Provider[] = []
  const supported = Platform.OS === 'ios' ? !!iosClientId : Platform.OS === 'android' && applicationId === expo.android.package
  if (!supported) return providers
  // Older Metro clients cannot load the SDK's enforcing native import.
  if (TurboModuleRegistry.get('RNGoogleSignin')) providers.push('google')
  if (Platform.OS === 'ios') {
    const apple = appleSdk()
    if (await apple.isAvailableAsync().catch(() => false)) providers.push('apple')
  }
  return providers
}

function googleFailure(stage: string, code: unknown) {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    const safeCode = /^(?:-?\d{1,6}|PLAY_SERVICES_NOT_AVAILABLE|SIGN_IN_REQUIRED|IN_PROGRESS|MISSING_TOKEN|DEVELOPER_ERROR)$/.test(String(code))
    console.info('[FitBest Google]', stage, safeCode ? String(code) : 'UNKNOWN')
  }
  return 'failed' as const
}

export async function authorizeSocial(provider: Provider): Promise<'authorized' | 'cancelled' | 'failed'> {
  let stage = 'sdk'
  try {
    if (provider === 'apple') {
      const apple = appleSdk()
      const credential = await apple.signInAsync()
      return credential.identityToken ? 'authorized' : 'failed'
    }
    const { GoogleSignin } = googleSdk()
    stage = 'configure'
    GoogleSignin.configure({ webClientId, iosClientId: Platform.OS === 'ios' ? iosClientId : undefined })
    stage = 'services'
    if (Platform.OS === 'android' && !await GoogleSignin.hasPlayServices()) return googleFailure(stage, 'PLAY_SERVICES_NOT_AVAILABLE')
    stage = 'signIn'
    const result = await GoogleSignin.signIn()
    if (result.type === 'cancelled') return 'cancelled'
    return result.data.idToken ? 'authorized' : googleFailure('token', 'MISSING_TOKEN')
  } catch (error) {
    const code = (error as { code?: string } | null)?.code
    if (code === 'ERR_REQUEST_CANCELED') return 'cancelled'
    return provider === 'google' ? googleFailure(stage, code) : 'failed'
  }
}
