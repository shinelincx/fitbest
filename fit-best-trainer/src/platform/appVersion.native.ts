import { nativeApplicationVersion, nativeBuildVersion } from 'expo-application'
import { Platform } from 'react-native'

export const nativePlatform = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : undefined
export async function getInstalledApp() {
  return { version: nativeApplicationVersion ?? '', build: nativeBuildVersion ?? '' }
}
