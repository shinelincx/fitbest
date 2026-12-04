import { expect, test } from '@playwright/test'

// Route the staff API fixtures through Playwright in every browser context.
test.use({ serviceWorkers: 'block' })

test('工厂标签可重印，门店确认建账携带区域、点位和责任人', async ({ page }) => {
  const id = '50ab62e7-0877-473e-8af9-5f68656dce06',
    sn = 'TM-2026-000001'
  const admin = { id, role: 'super', name: '验收员工', orgId: id }
  const catalog = {
    actor: id,
    manufacturer: true,
    producer: false,
    factories: [],
    models: [],
    warehouses: [],
    stores: [],
    staff: [],
    accounts: [],
    dealers: [],
    plans: [],
    parts: [],
    warehouseStaff: [],
  }
  const unit = {
    id,
    machine_id: id,
    serial_no: sn,
    model: 'TM',
    stage: 'installed',
    status: 'maintenance',
    gym_name: '验收门店',
  }
  await page.addInitScript((a) => {
    localStorage.setItem('fitbest_admin_token', 'fixture')
    localStorage.setItem('fitbest_admin_info', JSON.stringify(a))
  }, admin)
  let submitted: Record<string, string> | undefined
  await page.route('**/api/v1/admin/**', async (route) => {
    const url = new URL(route.request().url())
    let result: unknown = []
    if (url.pathname.endsWith('/context')) result = catalog
    if (url.pathname.endsWith('/units')) result = [unit]
    if (url.pathname.endsWith('/lookup'))
      result = {
        unit,
        access: { store: true, channel: false },
        events: [],
        work: [],
        parts: [],
        warranty: '待核实',
        qr: 'fb1.fixture',
      }
    if (url.pathname.endsWith('/labels')) result = [{ sn, qr: 'fb1.fixture' }]
    if (url.pathname.endsWith('/book')) {
      submitted = route.request().postDataJSON()
      unit.stage = 'booked'
      result = { sn }
    }
    await route.fulfill({ json: result })
  })
  await page.goto('/fit-best/equipment-assets')
  await page.getByRole('checkbox', { name: '选择 ' + sn }).check()
  await page.getByRole('button', { name: /打印所选标签/ }).click()
  await expect(page.locator('.asset-labels figure')).toContainText(sn)
  await expect(page.locator('.asset-labels svg')).toHaveCount(2)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.asset-print')).toBeVisible()
  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('button', { name: sn, exact: true }).click()
  await page.getByRole('button', { name: '门店建账', exact: true }).click()
  await page.getByLabel('场内区域').fill('有氧区')
  await page.getByLabel('点位编号').fill('A01')
  await page.getByLabel('责任人').fill('当班经理')
  await page.getByRole('button', { name: '确认提交' }).click()
  await expect.poll(() => submitted?.position).toBe('A01')
  await expect(page.getByRole('button', { name: '部署启用', exact: true })).toBeVisible()
})

test('技师预取后可离线扫码填写必填项，复网后上传一次', async ({ page, context }) => {
  const id = '50ab62e7-0877-473e-8af9-5f68656dce06',
    sn = 'TM-TEST-OFFLINE'
  const admin = { id, role: 'ops', name: '维护员工', orgId: id }
  const unit = { machine_id: id, serial_no: sn, stage: 'enabled', status: 'active' }
  const work = {
    id,
    kind: 'maintenance',
    status: 'assigned',
    description: '巡检',
    serial_no: sn,
    technician: id,
    checklist: [{ name: '润滑', required: true, photo: true }],
  }
  await page.addInitScript((a) => {
    localStorage.setItem('fitbest_admin_token', 'fixture')
    localStorage.setItem('fitbest_admin_info', JSON.stringify(a))
  }, admin)
  let uploaded = 0,
    completed = 0
  await page.route('**/api/v1/admin/**', async (r) => {
    const p = new URL(r.request().url()).pathname
    let result: unknown = []
    if (p.endsWith('/context'))
      result = {
        actor: id,
        manufacturer: false,
        models: [],
        factories: [],
        warehouses: [],
        dealers: [],
        staff: [],
        stores: [],
        plans: [],
        parts: [],
      }
    if (p.endsWith('/lookup'))
      result = {
        unit,
        qr: 'fb1.fixture',
        warranty: '在保',
        access: { channel: true, store: false },
        events: [],
        work: [work],
        parts: [],
      }
    if (p.endsWith('/work')) result = [work]
    if (p.endsWith('/media')) {
      uploaded++
      result = { id }
    }
    if (p.endsWith('/complete')) {
      completed++
      result = { id }
    }
    await r.fulfill({ json: result })
  })
  await page.goto('/fit-best/equipment-assets')
  await page.getByRole('menuitem', { name: '售后工单', exact: true }).click()
  await page.getByRole('button', { name: '预取工单' }).click()
  await expect(page.getByRole('button', { name: '提交完工' })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: '提交完工' }).click()
  await page.getByLabel('扫码头输入').fill(sn)
  await page.getByLabel('扫码头输入').press('Enter')
  await page.getByLabel('检查结果').fill('已润滑')
  await page
    .getByLabel('必拍照片')
    .setInputFiles({ name: 'visit.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([1, 2, 3]) })
  await page.getByRole('button', { name: '确认提交' }).click()
  await page.getByRole('menuitem', { name: '离线同步', exact: true }).click()
  await expect(page.getByText(/待同步/).last()).toBeVisible()
  expect(completed).toBe(0)
  await context.setOffline(false)
  await expect.poll(() => completed, { timeout: 12000 }).toBe(1)
  expect(uploaded).toBe(1)
})

test('替换机台账能打开原交付器械', async ({ page }) => {
  const actor = '50ab62e7-0877-473e-8af9-5f68656dce06'
  const original = 'TM-RETURNED'
  const replacement = 'TM-REPLACEMENT'
  await page.addInitScript((id) => {
    localStorage.setItem('fitbest_admin_token', 'fixture')
    localStorage.setItem('fitbest_admin_info', JSON.stringify({ id, role: 'gym_admin', name: '门店' }))
  }, actor)
  await page.route('**/api/v1/admin/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/lookup')) {
      const sn = url.searchParams.get('code')
      const isOriginal = sn === original
      await route.fulfill({
        json: {
          unit: { serial_no: sn, stage: isOriginal ? 'returned' : 'enabled', status: 'maintenance' },
          access: { store: true, channel: false },
          work: [],
          events: [],
          parts: [],
          warranty: '在保',
          exchanges: [{ id: actor, related_sn: isOriginal ? replacement : original, original: isOriginal }],
        },
      })
    } else {
      await route.fulfill({ json: url.pathname.endsWith('/context') ? { actor, dealers: [], warehouses: [] } : [] })
    }
  })
  await page.goto('/fit-best/equipment-assets')
  await page.getByPlaceholder('扫码或输入完整 SN').fill(replacement)
  await page.getByRole('button', { name: '查看', exact: true }).click()
  await page.locator('.asset-detail').getByRole('button', { name: original, exact: true }).click()
  await expect(page.locator('.asset-detail h2')).toHaveText(original)
  await expect(page.locator('.asset-detail').getByRole('button', { name: replacement, exact: true })).toBeVisible()
})
