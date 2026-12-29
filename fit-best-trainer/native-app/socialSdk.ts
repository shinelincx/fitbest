// Metro resolves these dependencies from the parent workspace at bundle time.
// Defer evaluation until the installed app has the corresponding native module.
export function googleSdk(): typeof import('@react-native-google-signin/google-signin') {
  return require('@react-native-google-signin/google-signin')
}

export function appleSdk(): typeof import('expo-apple-authentication') {
  return require('expo-apple-authentication')
}
