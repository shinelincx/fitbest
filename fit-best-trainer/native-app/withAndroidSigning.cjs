const { withAppBuildGradle } = require('expo/config-plugins')

// Keep signing outside Expo's generated android/ directory across prebuilds.
module.exports = function withAndroidSigning(config) {
  config = require('./withAndroidGoogle.cjs')(config)
  return withAppBuildGradle(config, mod => {
    const gradle = mod.modResults
    if (gradle.language !== 'groovy') throw new Error('FitBest requires a Groovy Android app build file')
    const apply = 'apply from: new File(rootDir.parentFile, "fitbest-signing.gradle")'
    if (!gradle.contents.includes(apply)) gradle.contents += '\n' + apply + '\n'
    return mod
  })
}
