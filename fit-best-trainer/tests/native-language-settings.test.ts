import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Exercise the actual native storage adapter, i18next instance and lazy JSON imports.
const values = vi.hoisted(() => new Map<string, string>())
vi.mock('expo-sqlite/kv-store', () => ({
  default: {
    getItemSync: (key: string) => values.get(key) ?? null,
    setItemSync: (key: string, value: string) => values.set(key, value),
  },
}))
vi.mock('../src/platform/localData', () => import('../src/platform/localData.native'))

const settingsLabels = {
  en: 'Settings', ja: '設定', ko: '설정', es: 'Ajustes', de: 'Einstellungen', fr: 'Réglages',
}

function setSystemLocale(locale: string) {
  // React Native normally exposes navigator.product without a browser language.
  vi.stubGlobal('navigator', { product: 'ReactNative' })
  const options = Intl.DateTimeFormat().resolvedOptions()
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ ...options, locale })
}

beforeEach(() => {
  vi.resetModules()
  values.clear()
  setSystemLocale('zh-CN')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.doUnmock('../src/i18n/locales/fr.json')
})

it('首次使用中文不加载其他语言包，手动切换六种语言按需读取真实设置页翻译', async () => {
  const { default: i18n, LANGS, LANG_KEY, getLangSetting, setLanguage, currentLangLabel } = await import('../src/i18n')
  expect(getLangSetting()).toBe('system')
  expect(i18n.t('设置')).toBe('设置')
  for (const { code, label } of LANGS) {
    if (code === 'zh-CN') continue
    expect(i18n.hasResourceBundle(code, 'translation')).toBe(false)
    await setLanguage(code)
    expect(i18n.hasResourceBundle(code, 'translation')).toBe(true)
    expect(i18n.t('设置')).toBe(settingsLabels[code])
    for (const key of ['语言', '跟随系统', '测量单位', '语音播报', '屏幕常亮', '心率设置', '时间格式',
      '12 小时制', '24 小时制', '主题色', '清除缓存', '退出登录', '注销账号', '语言切换失败，请重试。']) {
      expect(i18n.getResource(code, 'translation', key), code + ' ' + key).toBeTruthy()
    }
    expect(values.get(LANG_KEY)).toBe(code)
    expect(getLangSetting()).toBe(code)
    expect(currentLangLabel()).toBe(label)
  }
  const bundle = i18n.getResourceBundle('en', 'translation')
  await setLanguage('en')
  expect(i18n.getResourceBundle('en', 'translation')).toBe(bundle)
  await setLanguage('zh-CN')
  expect(i18n.t('设置')).toBe('设置')
  expect(getLangSetting()).toBe('zh-CN')
})

it('手动选择在重启后优先于系统语言，切回跟随系统后再次启动按新地区解析', async () => {
  const first = await import('../src/i18n')
  await first.setLanguage('fr')
  setSystemLocale('ko-KR')
  vi.resetModules()
  const second = await import('../src/i18n')
  await vi.waitFor(() => expect(second.default.t('设置')).toBe('Réglages'))
  expect(second.getLangSetting()).toBe('fr')
  await second.setLanguage('system')
  expect(second.default.t('设置')).toBe('설정')
  expect(values.get(second.LANG_KEY)).toBe('system')
  setSystemLocale('ja-JP')
  vi.resetModules()
  const third = await import('../src/i18n')
  await vi.waitFor(() => expect(third.default.t('设置')).toBe('設定'))
  expect(third.getLangSetting()).toBe('system')
})

it.each([['en-GB', 'en'], ['zh-Hant-TW', 'zh-CN'], ['de-AT', 'de'], ['es-MX', 'es'], ['it-IT', 'en']])(
  '无效偏好回退到系统语言 %s，对应 %s', async (locale, expected) => {
    values.set('fitbest:lang', 'obsolete')
    setSystemLocale(locale)
    const { default: i18n, getLangSetting } = await import('../src/i18n')
    await vi.waitFor(() => expect(i18n.language).toBe(expected))
    expect(getLangSetting()).toBe('system')
    expect(i18n.t('设置')).toBe(expected === 'zh-CN' ? '设置' : settingsLabels[expected as keyof typeof settingsLabels])
  },
)

it('返回前台时刷新系统语言，不覆盖正在懒加载或已经保存的手动选择', async () => {
  const { default: i18n, setLanguage, refreshSystemLanguage, LANG_KEY } = await import('../src/i18n')
  setSystemLocale('es-MX')
  await refreshSystemLanguage()
  expect(i18n.t('设置')).toBe('Ajustes')
  expect(values.has(LANG_KEY)).toBe(false)
  setSystemLocale('de-DE')
  await Promise.all([setLanguage('ja'), refreshSystemLanguage()])
  expect(i18n.language).toBe('ja')
  expect(values.get(LANG_KEY)).toBe('ja')
  await refreshSystemLanguage()
  expect(i18n.language).toBe('ja')
  await setLanguage('system')
  expect(i18n.language).toBe('de')
  expect(values.get(LANG_KEY)).toBe('system')
})

it('启动和前台刷新时语言包加载失败不抛出未处理异常，手动失败时保留上一次选择并可重试', async () => {
  const load = vi.fn(() => { throw new Error('missing translation bundle') })
  vi.doMock('../src/i18n/locales/fr.json', load)
  setSystemLocale('fr-CA')
  const { default: i18n, setLanguage, refreshSystemLanguage, LANG_KEY } = await import('../src/i18n')
  await vi.waitFor(() => expect(load).toHaveBeenCalled())
  await refreshSystemLanguage()
  expect(i18n.language).toBe('zh-CN')
  expect(values.has(LANG_KEY)).toBe(false)
  await setLanguage('en')
  await expect(setLanguage('fr')).rejects.toThrow()
  expect(values.get(LANG_KEY)).toBe('en')
  expect(i18n.t('设置')).toBe('Settings')
  await setLanguage('ko')
  expect(i18n.language).toBe('ko')
})

it('写入失败时恢复原语言，临时读取失败时不覆盖手动选择', async () => {
  const { default: i18n, setLanguage, refreshSystemLanguage, LANG_KEY } = await import('../src/i18n')
  const { localData } = await import('../src/platform/localData')
  await setLanguage('ja')
  vi.spyOn(localData, 'setItem').mockImplementationOnce(() => { throw new Error('storage') })
  await expect(setLanguage('ko')).rejects.toThrow('storage')
  expect(i18n.language).toBe('ja')
  expect(values.get(LANG_KEY)).toBe('ja')
  vi.spyOn(localData, 'getItem').mockImplementationOnce(() => { throw new Error('read') })
  await refreshSystemLanguage()
  expect(i18n.language).toBe('ja')
})

it('浏览器优先读取 navigator.language，页面 lang 和手动选择保持同步', async () => {
  vi.stubGlobal('navigator', { language: 'en-US' })
  vi.stubGlobal('document', { documentElement: { lang: '' } })
  const { default: i18n, setLanguage, refreshSystemLanguage } = await import('../src/i18n')
  await refreshSystemLanguage()
  expect(i18n.language).toBe('en')
  expect(document.documentElement.lang).toBe('en')
  await setLanguage('zh-CN')
  expect(document.documentElement.lang).toBe('zh-CN')
})

it('原生端直接读取本地六套语言包，避免 Metro 从 native-app/src 请求不存在的语言分包', async () => {
  vi.doMock('../src/i18n/bundles', () => import('../src/i18n/bundles.native'))
  try {
    const { default: i18n, LANGS, setLanguage } = await import('../src/i18n')
    for (const { code } of LANGS) {
      if (code === 'zh-CN') continue
      await setLanguage(code)
      expect(i18n.t('设置')).toBe(settingsLabels[code])
      expect(i18n.t('测量单位')).not.toBe('测量单位')
      if (code === 'en') {
        expect(i18n.t('视频', { count: 1 })).toBe('video')
        expect(i18n.t('课程', { count: 1 })).toBe('class')
        expect(i18n.t('课程', { count: 2 })).toBe('classes')
      }
      expect(i18n.t('8 组 · {{distance}} 跑步 · 8 个功能站', { distance: '4.97 mi' })).toContain('4.97 mi')
    }
    await setLanguage('system')
    expect(i18n.t('设置')).toBe('设置')
  } finally {
    vi.doUnmock('../src/i18n/bundles')
  }
})
