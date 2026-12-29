import { applicationId } from 'expo-application'
import { Platform, TurboModuleRegistry } from 'react-native'
import { expo } from './app.json'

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
    const apple = await import('expo-apple-authentication')
    if (await apple.isAvailableAsync().catch(() => false)) providers.push('apple')
  }
  return providers
}

export async function authorizeSocial(provider: Provider): Promise<'authorized' | 'cancelled' | 'failed'> {
  try {
    if (provider === 'apple') {
      const apple = await import('expo-apple-authentication')
      const credential = await apple.signInAsync()
      return credential.identityToken ? 'authorized' : 'failed'
    }
    const { GoogleSignin } = await import('@react-native-google-signin/google-signin')
    GoogleSignin.configure({ webClientId, iosClientId: Platform.OS === 'ios' ? iosClientId : undefined })
    if (Platform.OS === 'android' && !await GoogleSignin.hasPlayServices()) return 'failed'
    const result = await GoogleSignin.signIn()
    if (result.type === 'cancelled') return 'cancelled'
    return result.data.idToken ? 'authorized' : 'failed'
  } catch (error) {
    return (error as { code?: string } | null)?.code === 'ERR_REQUEST_CANCELED' ? 'cancelled' : 'failed'
  }
}
