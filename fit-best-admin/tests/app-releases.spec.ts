import { expect, test } from '@playwright/test'
import type { AdminInfo } from '../src/api/admin'
import type { AppRelease, AppReleaseChannel } from '../src/api/appReleases'

test('creates a multilingual draft and publishes it only for the selected platform', async ({ page }) => {
  const admin: AdminInfo = {
    id: 'platform-1', name: '测试管理员', phone: '13900000001', role: 'super',
    orgId: 'org-1', orgName: '测试组织', gymId: null, gymName: null,
  }
  await page.addInitScript(account => {
    localStorage.setItem('fitbest_admin_token', 'test-session')
    localStorage.setItem('fitbest_admin_info', JSON.stringify(account))
  }, admin)
  await page.route('**/admin/me', route => route.fulfill({ json: admin }))
  const channels: AppReleaseChannel[] = [
    { platform: 'ios', downloadUrl: null, effectiveVersion: null, revision: 1 },
    { platform: 'android', downloadUrl: null, effectiveVersion: null, revision: 1 },
  ]
  let draft: AppRelease | undefined
  await page.route('**/admin/system/app-releases**', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'GET') {
      const items = draft && draft.platform === url.searchParams.get('platform') ? [draft] : []
      return route.fulfill({ json: { channels, items, total: items.length } })
    }
    if (url.pathname.endsWith('/channels/android')) {
      expect(request.postDataJSON()).toEqual({ revision: 1, downloadUrl: 'https://example.com/android' })
      channels[1] = { ...channels[1], downloadUrl: 'https://example.com/android', revision: 2 }
      return route.fulfill({ status: 200 })
    }
    if (request.method() === 'POST') {
      const payload = request.postDataJSON()
      expect(payload).toMatchObject({
        platform: 'android', content: {
          buildNumber: 1012, versionName: '1.0.12', notes: { 'zh-CN': '新增训练提示', en: 'Added training prompts' },
        },
      })
      draft = { ...payload.content, id: 1, platform: payload.platform, status: 'draft', revision: 1,
        createdAt: '2026-12-03T12:00:00Z' }
      return route.fulfill({ json: draft })
    }
    if (draft && url.pathname.endsWith('/1/status')) {
      expect(request.postDataJSON()).toEqual({ revision: 1, enabled: true })
      channels[1].effectiveVersion = { versionName: draft.versionName, buildNumber: draft.buildNumber }
      draft = { ...draft, status: 'enabled', revision: 2 }
      return route.fulfill({ json: draft })
    }
    return route.abort()
  })

  await page.goto('/fit-best/my-password')
  await page.getByRole('menuitem', { name: '发布管理', exact: true }).click()
  await page.getByRole('menuitem', { name: 'iOS 版本发布', exact: true }).click()
  await expect(page).toHaveURL(/\/system\/app-releases$/)
  await expect(page.getByRole('heading', { name: 'iOS 当前生效版本' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Android 当前生效版本' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Android 版本发布', exact: true }).click()
  await expect(page).toHaveURL(/\/system\/app-releases\/android$/)
  const android = page.locator('.ant-card').filter({ has: page.getByRole('heading', { name: 'Android 当前生效版本' }) })
  const ios = page.locator('.ant-card').filter({ has: page.getByRole('heading', { name: 'iOS 当前生效版本' }) })
  await android.getByRole('button', { name: '配置下载地址' }).click()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'HTTPS 下载地址' }).fill('https://example.com/android')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(android.getByText('https://example.com/android', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: '新增版本' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: '版本名称' }).fill('1.0.12')
  await dialog.getByRole('spinbutton', { name: '内部版本号' }).fill('1012')
  await dialog.getByRole('textbox', { name: '简体中文更新说明' }).fill('新增训练提示')
  const english = dialog.getByRole('tab', { name: /English$/ })
  await english.press('Enter')
  await expect(english).toHaveAttribute('aria-selected', 'true')
  await dialog.getByRole('tabpanel').getByRole('textbox', { name: /^English\s*更新说明$/ }).fill('Added training prompts')
  const chinese = dialog.getByRole('tab', { name: /简体中文$/ })
  await chinese.press('Enter')
  await expect(chinese).toHaveAttribute('aria-selected', 'true')
  await expect(dialog.getByRole('textbox', { name: '简体中文更新说明' })).toHaveValue('新增训练提示')
  await dialog.getByRole('button', { name: '保存草稿' }).click()
  const row = page.getByRole('row').filter({ hasText: '1.0.12' })
  await expect(row.getByRole('cell', { name: '草稿', exact: true })).toBeVisible()
  await expect(android.getByText('暂无生效版本', { exact: true })).toBeVisible()

  await row.getByRole('button', { name: '发布', exact: true }).click()
  await page.getByRole('button', { name: '确认发布' }).click()
  await expect(android.getByText('1.0.12（1012）', { exact: true })).toBeVisible()
  await expect(ios).toHaveCount(0)

  await row.getByRole('button', { name: '编辑', exact: true }).click()
  dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('textbox', { name: '版本名称' })).toBeDisabled()
  await expect(dialog.getByRole('spinbutton', { name: '内部版本号' })).toBeDisabled()
  await expect(dialog.getByRole('textbox', { name: '简体中文更新说明' })).toHaveValue('新增训练提示')
})
