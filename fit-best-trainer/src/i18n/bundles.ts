import type { LangCode } from './index'

type OtherLang = Exclude<LangCode, 'zh-CN'>
// 非中文语言包懒加载，不影响首屏体积
export const loaders: Record<OtherLang, () => Promise<{ default: Record<string, string> }>> = {
  en: () => import('./locales/en.json'),
  ja: () => import('./locales/ja.json'),
  ko: () => import('./locales/ko.json'),
  es: () => import('./locales/es.json'),
  de: () => import('./locales/de.json'),
  fr: () => import('./locales/fr.json'),
}
