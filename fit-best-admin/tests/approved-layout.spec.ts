import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })

test('A 版概览、待办与窄屏横排筛选使用正式管理端入口', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('fitbest-admin:brand-filter', 'btwe')
    localStorage.setItem('fitbest_admin_token', 'test-session')
    localStorage.setItem('fitbest_admin_info', JSON.stringify({ id: 'admin-1', name: '测试管理员', role: 'super' }))
  })
  const sessionTrend = Array.from({ length: 60 }, (_, index) => ({
    date: new Date(Date.UTC(2026, 9, 3 + index)).toISOString().slice(0, 10), sessions: index % 9,
  }))
  await page.route('**/admin/overview*', route => {
    expect(new URL(route.request().url()).searchParams.has('app')).toBe(false)
    return route.fulfill({ json: {
    users: 24, sessionsToday: 5, sessionsThisWeek: 18, activeMachines: 4, gyms: 2,
    byType: [], sessionTrend, trainingRecordsTotal: null,
    } })
  })
  await page.route('**/admin/sessions?*', route => route.fulfill({ json: { items: [{
    id: 'training-1', userId: 'user-1', userNickname: '测试学员', machineType: 'treadmill',
    durationSec: 120, startedAt: '2026-12-01T12:30:00Z',
  }], total: 1, page: 1, pageSize: 5 } }))
  await page.route('**/admin/system/dictionary/machine-types', route => route.fulfill({ json: [{ code: 'treadmill', label: '跑步机', enabled: true }] }))
  await page.route('**/admin/feedback?*', route => route.fulfill({ json: { items: [], total: 2, canWrite: true } }))
  await page.route('**/admin/users?*', route => route.fulfill({ json: { items: [{
    id: 'user-1', nickname: '测试学员', status: 'active', createdAt: '2026-11-18', identities: [],
  }], total: 1, page: 1, pageSize: 20 } }))

  await page.goto('/fit-best/dashboard')
  await expect(page.locator('header').getByRole('heading', { name: '运营概览', level: 1 })).toBeVisible()
  await expect(page.locator('header').getByText('HYROX', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveCount(0)
  await expect(page.getByText('按日查看训练场次的变化')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '训练趋势' })).toBeVisible()
  await expect(page.getByRole('link', { name: '测试学员' })).toBeVisible()
  await expect(page.locator('.echarts-for-react canvas')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('dashboard-desktop.png'), animations: 'disabled' })
  await page.getByText('近 30 天', { exact: true }).click()
  await page.getByText('查看数据', { exact: true }).click()
  await expect(page.getByRole('table', { name: '器械训练趋势（场）' }).getByRole('row')).toHaveCount(31)
  await expect(page.getByRole('link', { name: '测试学员' })).toBeVisible()
  await expect(page.getByRole('link', { name: /待处理反馈.*2/ })).toBeVisible()
  await page.getByRole('link', { name: /待处理反馈/ }).click()
  await expect(page).toHaveURL(/\/feedback\?status=pending$/)
  await expect(page.getByRole('combobox', { name: '状态' })).toHaveValue('pending')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '打开导航' }).click()
  const navigation = page.getByRole('dialog', { name: '运营后台导航' })
  await navigation.getByRole('menuitem', { name: '用户管理' }).click()
  await navigation.getByRole('menuitem', { name: '账号管理' }).click()
  await expect(navigation).not.toBeVisible()
  await expect(page.locator('header').getByRole('heading', { name: '账号管理' })).toBeVisible()
  await expect(page.getByRole('list', { name: '用户列表' }).getByRole('link', { name: /查看明细/ })).toBeVisible()
  const field = await page.getByRole('form', { name: '用户筛选' }).locator('.admin-filter-field').evaluateAll(elements => elements.map(element => {
    const [label, input] = Array.from(element.children, child => child.getBoundingClientRect())
    return { gap: input.left - label.right, centerDifference: Math.abs(label.y + label.height / 2 - input.y - input.height / 2) }
  }))
  expect(field).toHaveLength(2)
  for (const { gap, centerDifference } of field) {
    expect(gap).toBeGreaterThan(0)
    expect(centerDifference).toBeLessThan(2)
  }
  expect(await page.getByRole('main').evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  await page.mouse.move(1, 1)
  await page.screenshot({ path: test.info().outputPath('users-mobile.png'), animations: 'disabled' })
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await expect.poll(() => page.getByRole('main').evaluate(node => Math.max(
      node.scrollWidth - node.clientWidth, document.documentElement.scrollWidth - innerWidth,
    ))).toBeLessThanOrEqual(1)
  }
})


test('各页品牌筛选按查询生效，跨页独立，详情返回保留账号筛选', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('fitbest-admin:brand-filter', 'btwe')
    localStorage.setItem('fitbest_admin_token', 'test-session')
    localStorage.setItem('fitbest_admin_info', JSON.stringify({ id: 'admin-1', name: '测试管理员', role: 'super' }))
  })
  const user = { id: 'user-1', nickname: '测试学员', status: 'active', createdAt: '2026-11-18',
    goals: { weeklySessions: 3, weeklyMinutes: 90 }, identities: [] }
  await page.route('**/admin/assets/context', route => route.fulfill({ json: { actor: 'admin-1', warehouses: [], dealers: [], plans: [], parts: [] } }))
  await page.route('**/admin/system/dictionary/machine-types', route => route.fulfill({ json: [] }))
  await page.route(/\/admin\/(users|training-records|device-sessions)(\?|$)/, route => {
    const url = new URL(route.request().url())
    return route.fulfill({ json: {
      items: url.pathname.endsWith('/users') ? [user] : [],
      total: url.pathname.endsWith('/users') ? 1 : 40,
      page: Number(url.searchParams.get('page') ?? 1),
      pageSize: 20,
    } })
  })
  await page.route('**/admin/users/user-1*', route => route.fulfill({ json: {
    ...user, sessions: [], registrations: [], trainingRecords: [],
  } }))

  const waitFor = (resource: string, app: string | null, pageNumber = 1) =>
    page.waitForRequest(request => {
      const url = new URL(request.url())
      return url.pathname.endsWith('/admin/' + resource) && url.searchParams.get('app') === app
        && Number(url.searchParams.get('page') ?? 1) === pageNumber
    })
  const chooseHyrox = async () => {
    const picker = page.getByRole('combobox', { name: '品牌', exact: true })
    await picker.click()
    await picker.press('ArrowDown')
    await picker.press('Enter')
  }

  const initial = waitFor('training-records', null)
  await page.goto('/fit-best/training-records')
  await initial
  await expect(page.locator('header').getByRole('combobox')).toHaveCount(0)
  await chooseHyrox()
  const training = waitFor('training-records', 'hyrox')
  await page.getByRole('button', { name: '查询' }).click()
  await training
  const next = waitFor('training-records', 'hyrox', 2)
  await page.locator('.ant-pagination-item-2').click()
  await next
  const reset = waitFor('training-records', null)
  await page.getByRole('button', { name: '重置' }).click()
  await reset

  await chooseHyrox()
  const again = waitFor('training-records', 'hyrox')
  await page.getByRole('button', { name: '查询' }).click()
  await again
  const devices = waitFor('device-sessions', null)
  await page.getByRole('menuitem', { name: '手环与器械会话' }).click()
  await devices
  await chooseHyrox()
  const deviceFilter = waitFor('device-sessions', 'hyrox')
  await page.getByRole('button', { name: '查询' }).click()
  await deviceFilter

  const users = waitFor('users', null)
  await page.goto('/fit-best/users')
  await users
  await chooseHyrox()
  const usersFiltered = waitFor('users', 'hyrox')
  await page.getByRole('button', { name: '查询' }).click()
  await usersFiltered
  await expect(page).toHaveURL(/brand=hyrox/)
  const detail = waitFor('users/user-1', null)
  await page.getByRole('link', { name: '查看明细' }).click()
  await detail
  const detailFiltered = waitFor('users/user-1', 'hyrox')
  await chooseHyrox()
  await detailFiltered
  const usersRestored = waitFor('users', 'hyrox')
  await page.getByRole('button', { name: '返回用户列表' }).click()
  await usersRestored
  await expect(page).toHaveURL(/\/users\?.*brand=hyrox/)
})
