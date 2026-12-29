const { withMainApplication, withAppBuildGradle } = require('expo/config-plugins')
module.exports = config => withMainApplication(withAppBuildGradle(config, mod => {
  const line = 'apply from: new File(rootDir.parentFile, "google-android.gradle")'
  if (!mod.modResults.contents.includes(line)) mod.modResults.contents += '\n' + line + '\n'
  return mod
}), mod => {
  const marker = 'PackageList(this).packages.apply {'
  const register = 'add(com.fitbest.www.FitBestGooglePackage())'
  if (!mod.modResults.contents.includes(marker)) throw Error('Check Android package registration')
  if (!mod.modResults.contents.includes(register)) {
    mod.modResults.contents = mod.modResults.contents.replace(marker, marker + '\n          ' + register)
  }
  return mod
})
