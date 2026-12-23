const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins')

// The system starting window precedes React Native. Let the JS layer reveal the
// brand once, without the template grid or a second launcher icon on Android 12+.
module.exports = function withLaunchBackground(config) {
  return withAndroidStyles(config, mod => {
    const set = (theme, name, value, targetApi) => {
      AndroidConfig.Styles.assignStylesValue(mod.modResults, {
        parent: { name: theme }, add: true, name: 'android:' + name, value, targetApi,
      })
    }
    const splash = 'Theme.App.SplashScreen'
    set(splash, 'windowBackground', '@android:color/white')
    set(splash, 'windowSplashScreenBackground', '@android:color/white', '31')
    set(splash, 'windowSplashScreenAnimatedIcon', '@android:color/transparent', '31')
    set('AppTheme', 'windowBackground', '@android:color/white')
    return mod
  })
}
