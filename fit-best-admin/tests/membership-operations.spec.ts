import { expect, test } from '@playwright/test'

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
  await expect(page.getByRole('heading', { name: '会员卡务' })).toBeVisible()
  await page.getByRole('tab', { name: '卡务审批与退款' }).click()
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
  await page.getByRole('tab', { name: '迟到入场核对' }).click()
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
