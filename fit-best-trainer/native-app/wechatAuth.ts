import { requireOptionalNativeModule } from 'expo'
import { randomUUID } from 'expo-crypto'
import type Wechat from 'expo-wechat'
import { expo } from './app.json'

const unavailable = '无法发起微信授权，请稍后重试。'

// Register only after the user has agreed and selected WeChat. Older native
// builds without the SDK must still be able to use the other login methods.
export function authorizeWechat(signal: AbortSignal): Promise<string | null> {
  const sdk = requireOptionalNativeModule<typeof Wechat>('ExpoWechat')
  if (!sdk) return Promise.reject(new Error(unavailable))
  const { appId, universalLink } = expo.extra.wechat
  const state = randomUUID()

  return new Promise((resolve, reject) => {
    let completed = false
    let listener: { remove(): void } | undefined
    const timer = setTimeout(() => finish(null, '微信授权超时，请重试。'), 120_000)
    function finish(code: string | null, error?: string) {
      if (completed) return
      completed = true
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      listener?.remove()
      if (error) reject(new Error(error))
      else resolve(code)
    }
    function cancel() { finish(null) }

    const start = async () => {
      if (signal.aborted) return cancel()
      signal.addEventListener('abort', cancel)
      const registered = sdk.isRegistered || await sdk.registerApp(appId, universalLink)
      if (completed) return
      if (!await sdk.isWXAppInstalled()) return finish(null, '请先安装微信，或使用手机号或邮箱登录。')
      if (completed) return
      if (!registered) return finish(null, unavailable)
      listener = sdk.addListener('onAuthResult', result => {
        if (result.errorCode === -2) return cancel()
        if (result.errorCode !== 0 || typeof result.code !== 'string' || !result.code.trim()) return finish(null, '微信授权失败，请重试。')
        if (result.state !== state) return finish(null, '微信授权信息不匹配，请重试。')
        finish(result.code)
      })
      // sendAuthRequest acknowledges dispatch only. The callback carries the code.
      if (!await sdk.sendAuthRequest('snsapi_userinfo', state)) finish(null, unavailable)
    }
    void start().catch(() => finish(null, unavailable))
  })
}
