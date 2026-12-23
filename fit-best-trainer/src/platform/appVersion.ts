import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { isNative } from './runtime'

const platform = Capacitor.getPlatform()
export const nativePlatform = isNative && (platform === 'ios' || platform === 'android') ? platform : undefined
export const getInstalledApp = () => App.getInfo()
