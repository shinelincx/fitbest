import { expo } from './app.json'

type Channel = 'phone' | 'email'
// AuthController requires six digits for SMS and email verification.
export const verificationLength = 6

export function verificationInput(value: string) {
  const digits = value.replace(/\D/g, '')
  return { digits: digits.slice(0, verificationLength), complete: digits.length === verificationLength }
}
export type LoginStep = Channel | 'phonePassword' | 'recoverPhone' | 'recoverEmail'
  | 'smsCode' | 'recoverPhoneCode' | 'recoverEmailCode' | 'wechatPhone' | 'wechatCode'

const previous: Partial<Record<LoginStep, LoginStep>> = {
  phonePassword: 'phone',
  smsCode: 'phone',
  recoverPhone: 'phonePassword',
  recoverEmail: 'email',
  recoverPhoneCode: 'recoverPhone',
  recoverEmailCode: 'recoverEmail',
  wechatPhone: 'phone',
  wechatCode: 'wechatPhone',
}

// An email address is verified by code only when recovering an existing account.
export function loginFlow(step: LoginStep) {
  // Keep the whole alternate-login footer hidden until native WeChat is verified.
  const showOtherMethods = expo.extra.wechat.enabled && (step === 'phone' || step === 'email')
  const binding = step === 'wechatPhone' || step === 'wechatCode'
  const recovery = step.startsWith('recover')
  const enteringCode = step.endsWith('Code')
  const password = step === 'email' || step === 'phonePassword'
  const email = step === 'email' || step === 'recoverEmail' || step === 'recoverEmailCode'
  const contact = email ? 'email' : 'sms'
  const mode = password ? 'password' : contact
  const codeStep: LoginStep | undefined = password ? undefined : binding ? 'wechatCode' : !recovery ? 'smsCode'
    : email ? 'recoverEmailCode' : 'recoverPhoneCode'
  return { recovery, binding, enteringCode, password, contact, mode, codeStep, back: previous[step], showOtherMethods } as const
}
