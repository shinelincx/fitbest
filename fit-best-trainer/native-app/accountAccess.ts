import {
  changePassword, currentUserId, EMAIL_RE, isCloudAuthed, loginAccount, loginWithEmail, loginWithSms,
  normalizeEmail, PHONE_RE, recoverPassword, setPassword, type Account, type Verification,
} from '../src/utils/auth'

export type LoginMode = 'sms' | 'email' | 'password'

export function contactError(mode: LoginMode, account: string) {
  const value = account.trim()
  if (mode === 'sms') return PHONE_RE.test(value) ? '' : '请输入正确的 11 位手机号'
  if (mode === 'email') return EMAIL_RE.test(value) ? '' : '请输入正确的邮箱地址'
  return PHONE_RE.test(value) || EMAIL_RE.test(value) ? '' : '请输入正确的手机号或邮箱'
}

export async function signInTrainer(mode: LoginMode, account: string, secret: string, recovery: boolean, device: string) {
  const error = contactError(mode, account)
  if (error) throw new Error(error)
  if (mode === 'password' && recovery) throw new Error('请使用验证码找回密码')
  if (mode === 'password' ? secret.length < 6 || secret.length > 32 : !/^\d{6}$/.test(secret)) {
    throw new Error(mode === 'password' ? '密码长度为 6 至 32 位' : '请输入 6 位验证码')
  }
  const target = account.includes('@') ? normalizeEmail(account) : account.trim()
  // 找回密码必须让服务端查找已有账号，不能沿用首次验证码登录时的自动注册行为。
  const profile = mode === 'password' ? await loginAccount(target, secret, device)
    : mode === 'sms' ? await loginWithSms(target, secret, recovery || undefined, device)
      : await loginWithEmail(target, secret, recovery || undefined, device)
  if (!isCloudAuthed() || currentUserId() !== profile.id) throw new Error('账号信息不匹配，请重新登录。')
  return profile
}

export function checkAccount(id: string) {
  if (!isCloudAuthed() || currentUserId() !== id) throw new Error('登录账号已切换')
}

export async function saveAccountPassword(
  user: Account,
  form: { old: string; next: string; confirmation: string; verification?: Verification },
) {
  checkAccount(user.id)
  if (!form.next.trim() || form.next.length < 6 || form.next.length > 32) throw new Error('密码长度为 6 至 32 位')
  if (form.next !== form.confirmation) throw new Error('两次输入的新密码不一致')
  if (!user.passwordHash) {
    await setPassword(user.id, form.next)
  } else if (form.verification) {
    const { channel, code } = form.verification
    if (!user[channel] || !/^\d{6}$/.test(code)) throw new Error('请先验证已有登录方式')
    await recoverPassword(user.id, form.next, form.verification)
    if (currentUserId() !== user.id) throw new Error('登录账号已切换')
    return 'reauth'
  } else {
    if (!form.old) throw new Error('请填写原密码')
    await changePassword(user.id, form.old, form.next)
  }
  return 'saved'
}
