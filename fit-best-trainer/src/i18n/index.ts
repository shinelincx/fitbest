import { loaders } from './bundles'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { localData } from '../platform/localData'

// 支持的语言；中文为源语言（代码里的中文原文即 key，无需中文翻译文件）
export const LANGS = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'es', label: 'Español' },
  { code: 'de', label: 'Deutsch' },
  { code: 'fr', label: 'Français' },
] as const

export type LangCode = (typeof LANGS)[number]['code']
export type LangSetting = LangCode | 'system'

export const LANG_KEY = 'fitbest:lang'

let lastSetting: LangSetting = 'system'
export function getLangSetting(): LangSetting {
  try {
    const v = localData.getItem(LANG_KEY)
    lastSetting = LANGS.some((l) => l.code === v) ? (v as LangCode) : 'system'
  } catch {
    // A temporary storage failure must not replace an explicit choice on resume.
  }
  return lastSetting
}

function resolve(setting: LangSetting): LangCode {
  if (setting !== 'system') return setting
  const nav = (globalThis.navigator?.language || Intl.DateTimeFormat().resolvedOptions().locale || 'zh-CN').toLowerCase()
  if (nav.startsWith('zh')) return 'zh-CN'
  const hit = LANGS.find((l) => l.code !== 'zh-CN' && nav.startsWith(l.code))
  return hit ? hit.code : 'en'
}

// Serialize startup, foreground refresh and manual switches. A refresh must read
// the preference *after* a pending selection has finished loading its bundle.
let pending = i18n.use(initReactI18next).init({
  lng: 'zh-CN',
  // 缺翻译时直接返回 key（即中文原文）
  fallbackLng: false,
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  resources: {},
  returnEmptyString: false,
}).then(() => applyLanguage(getLangSetting(), false)).catch(() => undefined)

async function applyLanguage(setting: LangSetting, persist: boolean): Promise<void> {
  const lang = resolve(setting)
  if (lang !== 'zh-CN' && !i18n.hasResourceBundle(lang, 'translation')) {
    const mod = await loaders[lang]()
    i18n.addResourceBundle(lang, 'translation', mod.default, true, true)
  }
  const previous = i18n.language
  try {
    if (lang !== previous) await i18n.changeLanguage(lang)
    if (persist) {
      localData.setItem(LANG_KEY, setting)
      lastSetting = setting
    }
  } catch (error) {
    if (i18n.language !== previous) await i18n.changeLanguage(previous)
    throw error
  }
  if (typeof document !== 'undefined') document.documentElement.lang = lang
}

export function setLanguage(setting: LangSetting): Promise<void> {
  const change = pending.then(() => applyLanguage(setting, true))
  // Report the error to the settings page without blocking later retries.
  pending = change.catch(() => undefined)
  return change
}

export function refreshSystemLanguage(): Promise<void> {
  pending = pending.then(() => {
    if (getLangSetting() === 'system') return applyLanguage('system', false)
  }).catch(() => undefined)
  return pending
}

export function currentLangLabel(): string {
  const setting = getLangSetting()
  if (setting === 'system') return '跟随系统'
  return LANGS.find((l) => l.code === setting)?.label ?? '简体中文'
}

export default i18n
