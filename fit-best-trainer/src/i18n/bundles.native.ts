import type { LangCode } from './index'

// Metro resolves lazy web chunks relative to native-app, outside the shared
// language directory. Use bundled, statically resolvable paths on the phone.
type OtherLang = Exclude<LangCode, 'zh-CN'>
export const loaders: Record<OtherLang, () => Promise<{ default: Record<string, string> }>> = {
  en: async () => ({ default: require('./locales/en.json') }),
  ja: async () => ({ default: require('./locales/ja.json') }),
  ko: async () => ({ default: require('./locales/ko.json') }),
  es: async () => ({ default: require('./locales/es.json') }),
  de: async () => ({ default: require('./locales/de.json') }),
  fr: async () => ({ default: require('./locales/fr.json') }),
}
