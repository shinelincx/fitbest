import { expect, test } from '@playwright/test'

test.use({ reducedMotion: 'reduce' })

test('运营后台核准退卡、登记回单及处理待核实的入场', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('fitbest_admin_token', 'membership-test-session')
    localStorage.setItem(
      'fitbest_admin_info',
      JSON.stringify({ id: 'manager', name: '组织管理员', role: 'org_admin', orgId: 'org' }),
    )
  })
  const gym = { id: 'gym', name: '海岸门店', org_id: 'org' }
  const request = {
    id: 'refund',
    card_id: 'card',
    kind: 'refund',
    card_name: '组合卡',
    member_name: '王怡',
    reason: '会员申请',
    state: 'pending',
    requested_by: 'clerk',
    requester: '门店经办',
    requested_at: '2026-12-01T12:30:00Z',
    approved_amount: null as number | null,
    actual_amount: null as number | null,
    refund_receipt: null as string | null,
  }
  const booking = {
    booking_id: 'visit',
    starts_at: '2026-12-01T08:00:00Z',
    ends_at: '2026-12-01T09:00:00Z',
    member_name: '王怡',
    card_name: '组合卡',
    benefit_kind: 'visit',
    amount: 1,
    review_state: 'awaiting_verification',
    evidence: null,
    occurred_at: null,
  }
  const writes: { path: string; body: Record<string, unknown> }[] = []
  await page.route('**/admin/door-access/gyms', (r) => r.fulfill({ json: [gym] }))
  await page.route('**/admin/membership/gyms/gym/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      writes.push({ path, body })
      if (path.endsWith('/review')) {
        request.state = 'approved'
        request.approved_amount = body.approvedAmount
      }
      if (path.endsWith('/refund')) {
        request.actual_amount = body.actualAmount
        request.refund_receipt = body.receipt
      }
      await route.fulfill({ json: {} })
    } else {
      await route.fulfill({ json: path.endsWith('/changes') ? [request] : [] })
    }
  })
  await page.route('**/admin/store-reservations/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (route.request().method() === 'POST') {
      writes.push({ path, body: route.request().postDataJSON() })
      await route.fulfill({ json: {} })
    } else await route.fulfill({ json: [booking] })
  })
  await page.goto('/fit-best/membership')
  await expect(page.getByRole('heading', { name: '会员卡台账' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '会员卡管理', exact: true })).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('tablist')).toHaveCount(0)
  await page.getByRole('menuitem', { name: '卡务审批与退款' }).click()
  await expect(page).toHaveURL(/\/membership\/changes$/)
  await page.getByRole('button', { name: '审批', exact: true }).click()
  const review = page.getByRole('dialog', { name: '审批卡务' })
  await expect(review.getByText('无受影响预约')).toBeVisible()
  await review.getByRole('combobox', { name: '审批结果' }).click()
  await page.locator('.ant-select-item-option').filter({ hasText: '同意' }).click()
  await review.getByRole('spinbutton', { name: '核准退款金额（元）' }).fill('80')
  await review.getByRole('button', { name: '确认提交' }).click()
  await expect(review).not.toBeVisible()
  expect(writes.at(-1)?.body).toEqual({ approved: true, approvedAmount: 80 })
  await page.getByRole('button', { name: '登记退款' }).click()
  const receipt = page.getByRole('dialog', { name: '登记线下退款' })
  await receipt.getByRole('textbox', { name: /退款凭据/ }).fill('柜台回单 123')
  await receipt.getByRole('button', { name: '确认提交' }).click()
  await expect(page.getByText(/实退 ¥80 · 柜台回单 123/)).toBeVisible()
  expect(writes.at(-1)?.body).toEqual({ actualAmount: 80, receipt: '柜台回单 123' })
  await page.getByRole('menuitem', { name: '迟到入场核对' }).click()
  await page.getByRole('button', { name: '确认未到店' }).click()
  const dialog = page.getByRole('dialog', { name: '确认未到店' })
  await dialog.getByRole('button', { name: '确认提交' }).click()
  await expect(dialog.getByText('请填写此项')).toBeVisible()
  await dialog.getByRole('textbox', { name: '未到店核实依据' }).fill('值班记录与完整门点事件已核对')
  await dialog.getByRole('button', { name: '确认提交' }).click()
  await expect(dialog).not.toBeVisible()
  expect(writes.at(-1)?.path).toMatch(/\/visit\/no-entry$/)
  expect(writes.at(-1)?.body).toEqual({ reason: '值班记录与完整门点事件已核对' })
})


test('会员卡管理的子菜单独立加载并保留经办门店', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('fitbest_admin_token', 'membership-test-session')
    localStorage.setItem('fitbest_admin_info', JSON.stringify({ id: 'manager', name: '组织管理员', role: 'org_admin', orgId: 'org' }))
  })
  const gyms = [{ id: 'first', name: '海岸门店' }, { id: 'second', name: '城北门店' }]
  await page.route('**/admin/assets/context', r => r.fulfill({ json: {} }))
  await page.route('**/admin/door-access/gyms', r => r.fulfill({ json: gyms }))
  const requests: string[] = []
  let price = 45
  await page.route(/\/admin\/(membership|store-reservations)\/gyms\//, route => {
    const path = new URL(route.request().url()).pathname.split('/gyms/')[1]
    requests.push(path)
    if (route.request().method() === 'PUT') {
      expect(path).toBe('second/entry-price')
      price = route.request().postDataJSON().price
      return route.fulfill({ status: 204, body: '' })
    }
    return route.fulfill({ json: path.endsWith('/entry-price') ? { price } : [] })
  })
  const header = page.locator('header')
  await page.goto('/fit-best/membership/products')
  await expect(header.getByRole('heading', { name: '会员卡产品' })).toBeVisible()
  await expect(page.getByRole('table')).toBeVisible()
  expect(requests).toEqual(['first/products'])
  await page.getByRole('combobox', { name: '经办门店' }).click()
  await page.locator('.ant-select-item-option').filter({ hasText: '城北门店' }).click()
  await expect.poll(() => requests.at(-1)).toBe('second/products')

  await page.getByRole('menuitem', { name: '储值入场价' }).click()
  await expect(page).toHaveURL(/\/membership\/entry-price$/)
  await expect(header.getByRole('heading', { name: '储值入场价' })).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '新建卡产品' })).toHaveCount(0)
  await page.getByRole('button', { name: '设置本店入场价' }).click()
  const dialog = page.getByRole('dialog', { name: '门店储值入场价' })
  await dialog.getByRole('spinbutton', { name: '本店每次入场金额（元）' }).fill('52')
  await dialog.getByRole('button', { name: '确认提交' }).click()
  await expect(page.getByText('52.00', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('52.00', { exact: true })).toBeVisible()

  await page.setViewportSize({ width: 320, height: 812 })
  await page.reload()
  await page.getByRole('button', { name: '打开导航' }).click()
  const nav = page.getByRole('dialog', { name: '运营后台导航' })
  await nav.getByRole('menuitem', { name: '临期待联系' }).click()
  await expect(nav).not.toBeVisible()
  await expect(page).toHaveURL(/\/membership\/expiry-contacts$/)
  await expect(page.getByRole('columnheader', { name: '提醒节点' })).toBeVisible()
  await expect.poll(() => requests.at(-1)).toBe('second/expiry-contacts')
  expect(await page.getByRole('main').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.goto('/fit-best/membership/entries')
  await expect(header.getByRole('heading', { name: '消费与充值流水' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: '选择会员' })).toBeVisible()
  await expect.poll(() => requests.includes('second/entries')).toBe(true)
})

test('无卡务权限时会员卡管理模块和直达入口均受限', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('fitbest_admin_token', 'membership-test-session')
    localStorage.setItem('fitbest_admin_info', JSON.stringify({ id: 'viewer', name: '只读账号', role: 'viewer', orgId: 'org' }))
  })
  await page.route('**/admin/assets/context', r => r.fulfill({ json: {} }))
  let requests = 0
  await page.route('**/admin/membership/**', r => { requests += 1; return r.abort() })
  await page.goto('/fit-best/membership/entry-price')
  await expect(page.getByText('无权访问此页面')).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '会员卡管理', exact: true })).toHaveCount(0)
  expect(requests).toBe(0)
})
