import { afterEach, expect, it, vi } from 'vitest'

const fixture = vi.hoisted(() => ({
  platform: 'android',
  getInfo: vi.fn(),
  request: vi.fn(),
}))
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => fixture.platform } }))
vi.mock('@capacitor/app', () => ({ App: { getInfo: fixture.getInfo } }))
vi.mock('../src/platform/runtime', () => ({ get isNative() { return fixture.platform !== 'web' } }))
vi.mock('../src/api/client', () => ({ request: fixture.request }))

afterEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

function version(buildNumber: number) {
  return { buildNumber, versionName: `1.0.${buildNumber}`, downloadUrl: 'https://example.com/download',
    notes: { 'zh-CN': '简中更新说明' } }
}

it('remembers each dismissed build across restarts while manual checks still return it', async () => {
  fixture.platform = 'android'
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key), setItem: values.set.bind(values) })
  fixture.getInfo.mockResolvedValue({ version: '1.0.9', build: '9' })
  fixture.request.mockResolvedValue(version(11))

  let updates = await import('../src/platform/appUpdates')
  expect(await updates.checkForAppUpdate()).toEqual(version(11))
  expect(fixture.request).toHaveBeenCalledWith('/app-releases/latest?platform=android', { noRefresh: true })
  expect(updates.useAppUpdates.getState()).toMatchObject({ installedVersion: '1.0.9', automaticUpdate: version(11) })
  updates.dismissAppUpdate(version(11), true)
  expect(updates.useAppUpdates.getState().automaticUpdate).toBeUndefined()

  vi.resetModules()
  updates = await import('../src/platform/appUpdates')
  expect(await updates.checkForAppUpdate()).toEqual(version(11))
  expect(updates.useAppUpdates.getState().automaticUpdate).toBeUndefined()
  fixture.request.mockResolvedValue(version(12))
  expect(await updates.checkForAppUpdate()).toEqual(version(12))
  expect(updates.useAppUpdates.getState().automaticUpdate).toEqual(version(12))
  updates.dismissAppUpdate(version(12), true)
  fixture.request.mockResolvedValue(version(11))
  await updates.checkForAppUpdate()
  expect(updates.useAppUpdates.getState().automaticUpdate).toBeUndefined()

  fixture.platform = 'ios'
  vi.resetModules()
  updates = await import('../src/platform/appUpdates')
  expect(await updates.checkForAppUpdate()).toEqual(version(11))
  expect(updates.useAppUpdates.getState().automaticUpdate).toEqual(version(11))
  expect(fixture.request).toHaveBeenLastCalledWith('/app-releases/latest?platform=ios', { noRefresh: true })
})

it('stays quiet for web, no release, installed or older builds and failed automatic checks', async () => {
  fixture.platform = 'web'
  let updates = await import('../src/platform/appUpdates')
  expect(await updates.checkForAppUpdate()).toBeUndefined()
  expect(fixture.request).not.toHaveBeenCalled()

  fixture.platform = 'ios'
  vi.resetModules()
  updates = await import('../src/platform/appUpdates')
  fixture.getInfo.mockResolvedValue({ version: '1.0.12', build: '12' })
  for (const response of [undefined, version(12), version(11)]) {
    fixture.request.mockResolvedValue(response)
    expect(await updates.checkForAppUpdate()).toBeUndefined()
    expect(updates.useAppUpdates.getState().automaticUpdate).toBeUndefined()
  }
  fixture.request.mockResolvedValueOnce(version(13)).mockRejectedValueOnce(new Error('offline'))
  expect(await updates.checkForAppUpdate()).toEqual(version(13))
  await expect(updates.checkForAppUpdate()).rejects.toThrow('offline')
  expect(updates.useAppUpdates.getState().automaticUpdate).toBeUndefined()
})
