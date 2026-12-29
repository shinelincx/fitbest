const fs = require('node:fs')
const path = require('node:path')
const { withDangerousMod } = require('expo/config-plugins')

// RNGoogleSignin 17 forwards the options dictionary but omits nonce in its iOS call.
// Keep this adapter local to the iOS prebuild until upstream exposes that option.
function bridgeNonce(source) {
  const call = 'signInWithPresentingViewController:presentingViewController hint:hint additionalScopes:scopes'
  const updated = call + ' nonce:options[@"nonce"] completion:'
  if (source.includes(updated)) return source
  const original = call + ' completion:'
  if (source.split(original).length !== 2) throw new Error('Check RNGoogleSignin iOS nonce support before building')
  return source.replace(original, updated)
}

module.exports = config => withDangerousMod(config, ['ios', async mod => {
  const pkg = require.resolve('@react-native-google-signin/google-signin/package.json', {
    paths: [mod.modRequest.projectRoot],
  })
  const file = path.join(path.dirname(pkg), 'ios/RNGoogleSignin.mm')
  const source = fs.readFileSync(file, 'utf8')
  const updated = bridgeNonce(source)
  if (source !== updated) fs.writeFileSync(file, updated)
  return mod
}])
module.exports.bridgeNonce = bridgeNonce
