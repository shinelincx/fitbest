import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('运动方式筛选和 CSV 使用同一条件，保留小数距离目标', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('fitbest_admin_token', 'test-session')
    localStorage.setItem('fitbest_admin_info', JSON.stringify({ id: 'admin-1', name: '测试管理员', role: 'super' }))
  })
  await page.route('**/admin/system/dictionary/machine-types', route => route.fulfill({ json: [] }))
  await page.route('**/admin/assets/context', route => route.fulfill({ json: {} }))
  const requests: URLSearchParams[] = []
  await page.route('**/admin/sessions?*', route => {
    const params = new URL(route.request().url()).searchParams
    requests.push(params)
    return route.fulfill({ json: {
      sportTypes: {
        items: [{ sportTypeCode: 2, label: '设定目标' }],
        targetTypes: [{ targetType: 1, label: '距离', unit: 'km' }],
      },
      items: [{ id: 's', machineType: 'spin', durationSec: 90, distanceM: 450,
        sportTypeCode: 2, targetType: 1, targetValue: 0.5, startedAt: '2026-12-01T12:30:00Z' }],
      total: 1, page: 1, pageSize: Number(params.get('pageSize')),
    } })
  })
  await page.goto('/fit-best/sessions')
  await expect(page.getByText('距离 0.5 km')).toBeVisible()
  await page.locator('.ant-form-item').filter({ hasText: '运动方式' }).locator('.ant-select').click()
  await page.locator('.ant-select-item-option').filter({ hasText: '设定目标' }).click()
  await page.getByRole('button', { name: /查\s*询/ }).click()
  await expect.poll(() => requests.at(-1)?.get('sportTypeCode')).toBe('2')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出筛选结果' }).click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(requests.at(-1)?.get('sportTypeCode')).toBe('2')
  expect(csv).toContain('设定目标,距离 0.5 km')
})
