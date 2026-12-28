import { expect, test, type Page } from '@playwright/test'
import type { AdminInfo } from '../src/api/admin'
import type { MachineNavigationConfig, WebsiteContent } from '../src/api/system'

const platformAdmin: AdminInfo = {
  id: 'platform-1', name: '测试管理员', phone: '13900000001', role: 'super',
  orgId: 'org-1', orgName: '测试组织', gymId: null, gymName: null,
}

const treadmill = { code: 'treadmill', label: '跑步机', segmentFields: [
  { key: 'speedKph', label: '速度（km/h）', min: 0, max: 25, defaultValue: 5 },
  { key: 'inclinePercent', label: '坡度（%）', min: -10, max: 30, defaultValue: 0 },
] }
const rower = { code: 'rower', label: '划船机', segmentFields: [
  { key: 'strokeRateSpm', label: '桨频（次/分钟）', min: 0, max: 120, precision: 0 },
  { key: 'paceSecondsPer500m', label: '配速（秒/500 米）', min: 1, max: 1800, precision: 0 },
] }

function useFixtureAccount(page: Page, admin: AdminInfo) {
  return page.addInitScript(account => {
    localStorage.setItem('fitbest_admin_token', 'test-session')
    localStorage.setItem('fitbest_admin_info', JSON.stringify(account))
  }, admin)
}

test('器械内容保存后关闭编辑框并刷新草稿列表', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/me', route => route.fulfill({ json: platformAdmin }))
  const entries: object[] = []
  await page.route('**/admin/system/equipment-content', route => route.fulfill({ json: {
    entries, mediaConfigured: true, machineTypes: [treadmill],
  } }))
  await page.route('**/admin/system/equipment-content/entries/*', route => {
    const { content, kind } = route.request().postDataJSON()
    const saved = { id: new URL(route.request().url()).pathname.split('/').at(-1), kind,
      revision: 1, draft: content, published: null }
    entries.push(saved)
    return route.fulfill({ json: saved })
  })

  await page.goto('/fit-best/equipment-content')
  await page.getByRole('button', { name: '新增视频点播' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: '名称' }).fill('跑步机教学草稿')
  await dialog.getByRole('button', { name: '保存草稿' }).click()
  await expect(dialog).toHaveCount(0)
  const row = page.getByRole('row').filter({ hasText: '跑步机教学草稿' })
  await expect(row.getByRole('cell', { name: '草稿', exact: true })).toBeVisible()
})

test('点播与实景视频均可配置分段并上传媒体', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/me', route => route.fulfill({ json: platformAdmin }))
  await page.route('**/admin/system/equipment-content', route => route.fulfill({ json: {
    entries: [], mediaConfigured: true, machineTypes: [treadmill, rower],
  } }))
  await page.route('**/admin/system/equipment-content/entries/*', async route => {
    const { content } = route.request().postDataJSON()
    expect(content.machineType).toBe('rower')
    expect(content.segments).toEqual([{ title: '热身', seconds: 60, targets: { strokeRateSpm: 24 } }])
    await route.fulfill({ json: {} })
  })
  for (const [name, path] of [['视频点播', ''], ['实景视频', '/scenic']]) {
    await page.goto('/fit-best/equipment-content' + path)
    await page.getByRole('button', { name: `新增${name}` }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: '上传 MP4 视频' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: '上传视频封面' })).toBeVisible()
    await expect(dialog.getByRole('textbox', { name: /封面.*地址/ })).toHaveCount(0)
    await expect(dialog.getByText('引用点播视频', { exact: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: '新增分段' }).click()
    await dialog.getByLabel('分段名称').fill('热身')
    await expect(dialog.getByRole('spinbutton', { name: /^(?:\*\s*)?速度（km\/h）$/ })).toHaveValue('5')
    await expect(dialog.getByLabel('坡度（%）')).toHaveValue('0')
    const type = dialog.getByRole('combobox', { name: '器械类型' })
    await type.click()
    await type.press('ArrowDown')
    await type.press('Enter')
    await expect(dialog.getByLabel('分段名称')).toHaveValue('热身')
    await expect(dialog.getByLabel('时长（秒）', { exact: true })).toHaveValue('60')
    await expect(dialog.getByLabel('桨频（次/分钟）')).toBeVisible()
    await expect(dialog.getByLabel('配速（秒/500 米）')).toBeVisible()
    await expect(dialog.getByLabel('坡度（%）')).toHaveCount(0)
    await expect(dialog.getByLabel('实景标定速度（km/h）')).toHaveCount(0)
    if (name === '视频点播') {
      await dialog.getByRole('textbox', { name: /^(?:\*\s*)?名称$/ }).fill('划船热身')
      await dialog.getByLabel('桨频（次/分钟）').fill('24')
      await dialog.getByRole('button', { name: '保存草稿' }).click()
    } else {
      await dialog.getByRole('button', { name: '关闭', exact: true }).filter({ hasText: '关闭' }).click()
    }
    await expect(dialog).toHaveCount(0)
  }
})

test('OSS 状态可重新检测并恢复上传入口', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/me', route => route.fulfill({ json: platformAdmin }))
  let mediaConfigured = false
  await page.route('**/admin/system/equipment-content', route => route.fulfill({ json: {
    entries: [], machineTypes: [treadmill], mediaConfigured,
  } }))
  await page.goto('/fit-best/equipment-content')
  await expect(page.getByText('阿里云 OSS 尚未配置', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '新增视频点播' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: '上传视频封面' })).toBeDisabled()
  await dialog.getByRole('button', { name: '关闭', exact: true }).filter({ hasText: '关闭' }).click()
  mediaConfigured = true
  await page.getByRole('button', { name: '重新检测' }).click()
  await expect(page.getByText('阿里云 OSS 尚未配置', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '新增视频点播' }).click()
  await expect(dialog.getByRole('button', { name: '上传视频封面' })).toBeEnabled()
})

test('媒体加号上传后可以预览缩略图和删除关联', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/system/equipment-content', route => route.fulfill({ json: {
    entries: [], machineTypes: [treadmill], mediaConfigured: true,
  } }))
  const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5F8AAAAASUVORK5CYII='
  await page.route('**/admin/system/equipment-content/media', route => route.fulfill({
    json: { id: 'cover-1', url: '/mock-media/upload', headers: {} },
  }))
  await page.route('**/mock-media/upload', route => route.fulfill({ status: 200, body: '' }))
  await page.route('**/admin/system/equipment-content/media/cover-1/complete', route => route.fulfill({ json: {} }))
  await page.route('**/admin/system/equipment-content/media/cover-1', route => route.fulfill({
    json: { url: 'data:image/png;base64,' + data },
  }))
  await page.route('**/admin/system/equipment-content/entries/*', route => {
    expect(route.request().postDataJSON().content.imageId).toBeNull()
    return route.fulfill({ json: {} })
  })
  await page.goto('/fit-best/equipment-content')
  await page.getByRole('button', { name: '新增视频点播' }).click()
  const editor = page.getByRole('dialog', { name: '新增视频点播' })
  await editor.getByRole('textbox', { name: '名称' }).fill('封面操作回归')
  const choosing = page.waitForEvent('filechooser')
  await editor.getByRole('button', { name: '上传视频封面' }).click()
  await (await choosing).setFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') })
  const thumb = editor.getByRole('button', { name: '查看图片' })
  await expect(thumb.locator('img')).toBeVisible()
  await thumb.click()
  const preview = page.getByRole('dialog', { name: '图片预览' })
  await expect(preview.getByRole('img', { name: '图片预览' })).toBeVisible()
  await preview.getByRole('button', { name: '关闭' }).click()
  await editor.getByRole('button', { name: '删除图片' }).click()
  await expect(thumb).toHaveCount(0)
  await editor.getByRole('button', { name: '保存草稿' }).click()
  await expect(editor).toHaveCount(0)
})

test('门禁管理员审批卡号并向指定门店提交授权', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  let approved = false
  let granted = false
  const request = { id: 'card-1', kind: 'card', card_no: '001234', card_hint: '••••1234',
    nickname: '门禁账号', created_at: '2026-11-29T14:00:00Z' }
  await page.route('**/admin/door-access/**', route => {
    const endpoint = new URL(route.request().url()).pathname.split('/door-access/')[1]
    if (endpoint === 'queue') return route.fulfill({ json: approved ? [] : [request] })
    if (endpoint === 'gyms') return route.fulfill({ json: [{ id: 'gym-1', name: '试点门店', org_id: 'org-1', configured: true }] })
    if (endpoint === 'lookup') return route.fulfill({ json: {
      userId: 'account-1', nickname: '门禁账号', phoneHint: '139****1234', requests: approved ? [request] : [],
    } })
    if (endpoint === 'requests/card-1/review') {
      approved = route.request().postDataJSON().approve === true
      return route.fulfill({ json: {} })
    }
    if (endpoint === 'grants' && route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toMatchObject({ userId: 'account-1', gymIds: ['gym-1'], cardId: 'card-1' })
      granted = true
      return route.fulfill({ json: {} })
    }
    if (endpoint === 'grants') return route.fulfill({ json: granted ? [
      { id: 'grant-1', nickname: '门禁账号', gym_name: '试点门店', state: 'queued', allowed: true, card_state: 'queued' },
    ] : [] })
    return route.abort()
  })
  await page.goto('/fit-best/door-access/applications')
  await expect(page.getByText('门禁卡 · 001234')).toBeVisible()
  await page.getByRole('button', { name: '通过', exact: true }).click()
  await expect(page.getByText('审核已通过')).toBeVisible()
  await expect(page.getByRole('combobox', { name: '管理门店' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: '通行授权', exact: true })).toHaveCount(0)
  await page.goto('/fit-best/door-access/grants')
  await page.getByRole('combobox', { name: '管理门店' }).click()
  await page.getByText('试点门店', { exact: true }).click()
  await page.getByLabel('已验证手机号').fill('13900001234')
  await page.getByRole('button', { name: '查询账号' }).click()
  await expect(page.getByText('门禁账号 · 139****1234')).toBeVisible()
  await page.getByRole('combobox', { name: '门禁卡凭证' }).click()
  await page.getByText(/门禁卡 ••••1234/).click()
  await page.getByRole('button', { name: '下发门禁' }).click()
  await expect(page.getByText('已提交门店授权，等待设备确认')).toBeVisible()
  await expect(page.getByRole('button', { name: '撤销本店授权' })).toBeVisible()
})

test('门禁内部自建应用可以留空部门并自动获取根部门', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  let internal = false
  let teamSaved = false
  await page.route('**/admin/door-access/**', route => {
    const endpoint = new URL(route.request().url()).pathname.split('/door-access/')[1]
    if (endpoint === 'operations/application') {
      if (route.request().method() === 'PUT') {
        expect(route.request().postDataJSON()).toMatchObject({ internal: true, appKey: '', appSecret: '', appNo: '__UNI__TEST01' })
        internal = true
      }
      return route.fulfill({ json: { configured: true, encrypted: true, enabled: true, internal } })
    }
    if (endpoint === 'operations/teams') return route.fulfill({ json: [
      { id: 'org-1', name: '门禁组织', internal, enabled: teamSaved },
    ] })
    if (endpoint === 'operations/teams/org-1') {
      expect(route.request().postDataJSON()).toMatchObject({ authTeamNo: 'TEAM-TEST', departmentNo: '', enabled: true })
      teamSaved = true
      return route.fulfill({ json: {} })
    }
    return route.fulfill({ json: [] })
  })
  await page.goto('/fit-best/door-access?view=hik')
  await page.getByLabel('海康应用编号').fill('__UNI__TEST01')
  await page.getByRole('checkbox', { name: /内部自建应用/ }).check()
  await page.getByRole('button', { name: '保存应用配置' }).click()
  await expect(page.getByText('海康应用配置已保存')).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '海康初始化配置' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '海康团队授权', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('应用密钥')).toHaveAttribute('placeholder', '••••••••')
  await expect(page.getByLabel('海康用户访问凭证')).toHaveAttribute('placeholder', '••••••••')
  await expect(page.getByLabel('部门编号')).toHaveAttribute('placeholder', '启用时留空自动获取根部门')
  await page.getByLabel('授权团队编号').fill('TEAM-TEST')
  await page.getByRole('checkbox', { name: '启用团队' }).check()
  await page.getByRole('button', { name: '校验并保存' }).click()
  await expect(page.getByText('组织海康授权已保存')).toBeVisible()
  expect(teamSaved).toBe(true)
})

test('门禁门点直接控门并可查询海康通行记录', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  const device = { id: 'device-1', gym_id: 'gym-1', gym_name: '试点门店', name: '训练区设备',
    serial: 'TEST-1', enabled: true, managed: true, team_active: true }
  const point = { id: 'point-2', door_no: 2, channel_no: 1, name: '训练区入口', enabled: true }
  const commands: string[] = []
  const secondDevice = { ...device, id: 'device-2', name: '大厅设备', serial: 'SECOND-22', points: [
    { ...point, id: 'point-3', name: '大厅正门' }, { ...point, id: 'point-4', name: '大厅侧门' },
  ] }
  let connectivityChecks = 0
  let passageRequests = 0
  let activityRequests = 0
  await page.route('**/admin/door-access/**', route => {
    const url = new URL(route.request().url())
    const endpoint = url.pathname.split('/door-access/')[1]
    if (endpoint === 'operations/devices') return route.fulfill({ json: [{ ...device, points: [point] }, secondDevice] })
    if (endpoint === 'operations/devices/device-1/points') return route.fulfill({ json: [point] })
    if (endpoint === 'operations/devices/device-1/connectivity') {
      return route.fulfill({ json: { online: connectivityChecks++ === 0 ? 1 : 0, model: 'TEST', firmware: '' } })
    }
    if (endpoint === 'operations/devices/device-1' && route.request().method() === 'PUT') {
      expect(route.request().postDataJSON()).toMatchObject({
        name: '训练区设备', pointId: point.id,
        points: [{ name: '训练区新入口', doorNo: 2, channelNo: 1, enabled: true }],
      })
      point.name = '训练区新入口'
      return route.fulfill({ json: { id: device.id } })
    }
    if (endpoint === 'operations/devices/device-1/points/point-2/control') {
      commands.push(route.request().postDataJSON().command)
      return route.fulfill({ json: { status: 'accepted', reference: 'TRACE-TEST' } })
    }
    if (endpoint === 'operations/passages') {
      passageRequests += 1
      expect(url.searchParams.get('deviceId')).toBe(device.id)
      expect(url.searchParams.get('pointId')).toBe(point.id)
      expect(url.searchParams.get('from')).toBe('2026-12-01T00:00')
      return route.fulfill({ json: { count: 21, items: [
        { id: 'passage-1', time: '2026-12-01 09:30:00', point: point.name, person: '••••1234', method: '刷卡', result: '认证成功' },
      ] } })
    }
    if (endpoint === 'operations/activity') {
      activityRequests += 1
      expect(url.searchParams.get('category')).toBe('audit')
      return route.fulfill({ json: [{ id: 'log-1', action: 'door.device.save', actor: '测试管理员' }] })
    }
    return route.fulfill({ json: [] })
  })

  await page.goto('/fit-best/door-access/control-access')
  await expect(page).toHaveURL(/door-access\/devices$/)
  await expect(page.getByRole('menuitem', { name: '控门权限', exact: true })).toHaveCount(0)
  const row = page.getByRole('row').filter({ hasText: device.name })
  const secondRow = page.getByRole('row').filter({ hasText: secondDevice.name })
  const query = page.getByRole('button', { name: '查询', exact: true })
  const reset = page.getByRole('button', { name: '重置', exact: true })
  await expect(row.getByRole('cell', { name: '训练区入口', exact: true })).toBeVisible()
  await expect(row.getByRole('cell', { name: '2', exact: true })).toBeVisible()
  await expect(row.getByRole('cell', { name: '已启用', exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: '操作', exact: true })).toHaveCount(1)
  await expect(page.getByRole('combobox', { name: '控门类型' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '新增门点' })).toHaveCount(0)
  for (const [label, text] of [['门点名称', '训练区入口'], ['设备名称', '训练区设备'], ['序列号', 'test-1']]) {
    await page.getByLabel(label, { exact: true }).fill(text)
    await query.click()
    await expect(row).toBeVisible()
    await expect(secondRow).toHaveCount(0)
    await reset.click()
    await expect(secondRow).toBeVisible()
  }
  await page.getByLabel('门点名称').fill('找不到的门点')
  await query.click()
  await expect(page.getByText('没有匹配的门禁设备')).toBeVisible()
  await reset.click()
  await expect(secondRow.getByText('待确认门点')).toBeVisible()
  await expect(secondRow.getByRole('button', { name: '大厅设备 · 开门' })).toBeDisabled()
  const checkStatus = row.getByRole('button', { name: '刷新设备状态 · 训练区设备' })
  await checkStatus.click()
  await expect(row.getByRole('status')).toHaveText('在线')
  await checkStatus.click()
  await expect(row.getByRole('status')).toHaveText('离线')
  await expect(secondRow.getByRole('status')).toHaveText('未查询')
  for (const label of ['开门', '关门', '常开', '常关']) {
    await row.getByRole('button', { name: '训练区入口 · ' + label, exact: true }).click()
    await expect(page.getByText(/海康已接收 · TRACE-TEST/)).toBeVisible()
  }
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(commands).toEqual(['open', 'close', 'alwaysOpen', 'alwaysClose'])
  await row.getByRole('button', { name: '编辑 · 训练区设备' }).click()
  const deviceEditor = page.getByRole('dialog', { name: '编辑设备 · 训练区设备' })
  await expect(deviceEditor.getByLabel('设备名称')).toHaveValue('训练区设备')
  await expect(deviceEditor.getByLabel('门点名称')).toHaveValue('训练区入口')
  await deviceEditor.getByLabel('门点名称').fill('训练区新入口')
  await deviceEditor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(deviceEditor).toHaveCount(0)
  await expect(row.getByRole('cell', { name: '训练区新入口', exact: true })).toBeVisible()

  await page.getByRole('menuitem', { name: '人员通行记录', exact: true }).click()
  await page.getByRole('combobox', { name: '门禁设备' }).click()
  await page.getByText('试点门店 · 训练区设备', { exact: true }).click()
  await page.getByRole('combobox', { name: '门点' }).click()
  await page.getByText('训练区新入口', { exact: true }).click()
  async function expectLatestHour() {
    const start = new Date(await page.getByLabel('开始时间').inputValue()).getTime()
    const end = new Date(await page.getByLabel('结束时间').inputValue()).getTime()
    expect(Date.now() - end).toBeLessThan(120_000)
    expect(end - start).toBe(3_600_000)
  }
  await expectLatestHour()
  await page.getByLabel('开始时间').fill('2026-12-01T00:00')
  await page.getByLabel('结束时间').fill('2026-12-01T12:00')
  expect(passageRequests).toBe(0)
  await page.getByRole('button', { name: '查询', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: '••••1234' })).toContainText('刷卡')
  await page.getByLabel('开始时间').fill('2026-12-01T03:00')
  await page.getByRole('button', { name: '下一页', exact: true }).click()
  await expect.poll(() => passageRequests).toBe(2)
  await page.getByRole('button', { name: '重置', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: '••••1234' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '查询', exact: true })).toBeDisabled()
  await expectLatestHour()
  await page.getByRole('menuitem', { name: '门禁操作日志', exact: true }).click()
  await expect(page.getByRole('main', { name: '门禁操作日志' })).toBeVisible()
  await expectLatestHour()
  await page.getByRole('combobox', { name: '日志类型' }).click()
  await page.locator('.ant-select-dropdown:visible').getByText('后台操作', { exact: true }).click()
  expect(activityRequests).toBe(0)
  await page.getByRole('button', { name: '查询', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: 'door.device.save' })).toBeVisible()
  await page.getByLabel('开始时间').fill('2026-12-01T00:00')
  await page.getByRole('button', { name: '重置', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: 'door.device.save' })).toHaveCount(0)
  await expect(page.locator('form.admin-filters').getByText('控门操作', { exact: true })).toBeVisible()
  await expectLatestHour()
  expect(activityRequests).toBe(1)
})


test('门禁设备在弹窗中选择海康设备并保存单个门点', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  let device: object | undefined
  await page.route('**/admin/door-access/**', route => {
    const request = route.request()
    const endpoint = new URL(request.url()).pathname.split('/door-access/')[1]
    if (endpoint === 'gyms') return route.fulfill({ json: [{ id: 'gym-1', org_id: 'org-1', name: '试点门店' }] })
    if (endpoint === 'operations/teams/org-1/devices') return route.fulfill({ json: {
      count: 1, items: [{ serial: 'HIK-01', name: '大厅门禁', model: '测试型号', online: 1 }],
    } })
    if (endpoint === 'operations/devices' && request.method() === 'POST') {
      expect(request.postDataJSON()).toMatchObject({ gymId: 'gym-1', serial: 'HIK-01', name: '大厅门禁',
        points: [{ name: '大厅入口', doorNo: 2, channelNo: 3, enabled: true }] })
      device = { id: 'hik-1', name: '大厅门禁', gym_name: '试点门店', org_id: 'org-1', serial: 'HIK-01',
        enabled: true, team_active: true, points: [{ id: 'point-1', name: '大厅入口', door_no: 2, channel_no: 3, enabled: true }] }
      return route.fulfill({ json: { id: 'hik-1' } })
    }
    if (endpoint === 'operations/devices') return route.fulfill({ json: device ? [device] : [] })
    return route.fulfill({ json: { canControl: true } })
  })
  await page.goto('/fit-best/door-access/devices')
  await page.getByRole('button', { name: '新增设备', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '新增设备' })
  await dialog.getByRole('combobox', { name: '门店' }).click()
  await page.getByText('试点门店', { exact: true }).click()
  await dialog.getByRole('button', { name: '查询已授权设备' }).click()
  await dialog.getByRole('combobox', { name: '海康设备' }).click()
  await page.getByText(/大厅门禁 · HIK-01/).click()
  await dialog.getByLabel('门点名称').fill('大厅入口')
  await dialog.getByLabel('门号', { exact: true }).fill('2')
  await dialog.getByLabel('通道号').fill('3')
  await dialog.getByRole('button', { name: '新增设备', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const savedRow = page.getByRole('row').filter({ hasText: '大厅门禁' })
  await expect(savedRow.getByRole('cell', { name: '大厅入口', exact: true })).toBeVisible()
  await expect(savedRow.getByRole('cell', { name: '3', exact: true })).toBeVisible()
})

test('门禁用户弹窗保留卡号前导零并按设备提交时间段授权', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  let added = false
  let windowAdded = false
  const searches: object[] = []
  const userFilters: Array<{ gymId: string | null; deviceId: string | null }> = []
  await page.route('**/admin/door-access/**', route => {
    const request = route.request()
    const endpoint = new URL(request.url()).pathname.split('/door-access/')[1]
    if (endpoint === 'gyms') return route.fulfill({ json: [{ id: 'gym-1', name: '试点门店', timezone: 'Asia/Shanghai',
      configured: true, devices: [{ id: 'device-1', name: '大厅门禁', min_lead_minutes: 5 },
        { id: 'device-2', name: '未验证门禁' }] }] })
    if (endpoint === 'user-options') {
      searches.push(request.postDataJSON())
      return route.fulfill({ json: [{ userId: 'user-1', nickname: '门禁测试员', phoneHint: '139****1234' }] })
    }
    if (endpoint === 'users' && request.method() === 'POST') {
      expect(request.postData()).toMatch(/name="cardNo"\r?\n\r?\n00001234/)
      expect(request.postData()).toMatch(/name="deviceIds"\r?\n\r?\ndevice-1/)
      added = true
      return route.fulfill({ status: 200 })
    }
    if (endpoint === 'users') {
      const params = new URL(request.url()).searchParams
      userFilters.push({ gymId: params.get('gymId'), deviceId: params.get('deviceId') })
      return route.fulfill({ json: added ? [{
      id: 'grant-1', nickname: '门禁测试员', gym_name: '试点门店', device_name: '大厅门禁',
      allowed: true, state: 'queued', grant_type: 'regular', card_state: 'queued', card_hint: '••••1234',
      }] : [] })
    }
    if (endpoint === 'temporary-grants') {
      expect(request.postDataJSON()).toEqual({ gymId: 'gym-1', userId: 'user-1', phone: '13900001234', deviceId: 'device-1', mode: 'window',
        startsAt: '2027-09-01T08:00:00', endsAt: '2027-09-01T09:00:00' })
      windowAdded = true
      return route.fulfill({ json: { id: 'grant-2' } })
    }
    return route.abort()
  })
  await page.goto('/fit-best/door-access')
  await expect(page.getByRole('menuitem', { name: '门禁用户', exact: true })).toBeVisible()
  for (const name of ['申请审核', '通行授权', '凭证代录']) await expect(page.getByRole('menuitem', { name })).toHaveCount(0)
  async function pickUserAndDevice(title: string) {
    await page.getByRole('button', { name: title, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: title })
    await dialog.getByRole('combobox', { name: '门店', exact: true }).click()
    await page.locator('.ant-select-dropdown:visible').getByText('试点门店', { exact: true }).click()
    await dialog.getByRole('button', { name: '选择用户' }).click()
    const picker = page.getByRole('dialog', { name: '关联用户', exact: true })
    if (title === '新增用户') await picker.getByLabel('用户名').fill('门禁测试')
    else await picker.getByLabel('手机号', { exact: true }).fill('13900001234')
    await picker.getByRole('button', { name: '查询', exact: true }).click()
    await picker.getByRole('row').filter({ hasText: '门禁测试员' }).getByRole('button', { name: '选择', exact: true }).click()
    await expect(picker).toHaveCount(0)
    await expect(dialog.getByText('门禁测试员 · 139****1234', { exact: true })).toBeVisible()
    await dialog.getByRole('combobox', { name: '门禁设备' }).click()
    await page.locator('.ant-select-dropdown:visible').getByText('大厅门禁', { exact: true }).click()
    if (title === '新增用户') await dialog.getByRole('combobox', { name: '门禁设备' }).press('Escape')
    return dialog
  }
  const add = await pickUserAndDevice('新增用户')
  await expect(add.getByRole('button', { name: '添加人脸照片' })).toBeEnabled()
  await add.getByLabel('NFC 卡号').fill('00001234')
  await add.getByRole('button', { name: '添加用户', exact: true }).click()
  await expect(add).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: '门禁测试员' })).toContainText('••••1234')
  const temporary = await pickUserAndDevice('临时授权')
  await expect(temporary.getByRole('radio', { name: '一次性授权' })).toBeDisabled()
  const from = temporary.getByPlaceholder('开始时间')
  const to = temporary.getByPlaceholder('结束时间')
  await from.fill('2027-09-01 08:00')
  await from.press('Enter')
  await to.fill('2027-09-01 09:00')
  await to.press('Enter')
  await temporary.getByRole('button', { name: '提交授权' }).click()
  await expect(temporary).toHaveCount(0)
  expect(windowAdded).toBe(true)
  const filter = page.locator('form.admin-filters')
  const lookup = filter.getByRole('button', { name: '查询', exact: true })
  await expect(lookup).toBeEnabled()
  const beforeFilter = userFilters.length
  await filter.getByRole('combobox', { name: '门店', exact: true }).click()
  await page.locator('.ant-select-dropdown:visible').getByText('试点门店', { exact: true }).click()
  await filter.getByRole('combobox', { name: '门禁设备', exact: true }).click()
  await page.locator('.ant-select-dropdown:visible').getByText('大厅门禁', { exact: true }).click()
  expect(userFilters).toHaveLength(beforeFilter)
  await lookup.click()
  await expect.poll(() => userFilters.at(-1)).toEqual({ gymId: 'gym-1', deviceId: 'device-1' })
  await filter.getByRole('button', { name: '重置', exact: true }).click()
  await expect(filter.getByRole('combobox', { name: '门禁设备', exact: true })).toBeDisabled()
  await expect.poll(() => userFilters.at(-1)).toEqual({ gymId: null, deviceId: null })
  expect(searches).toEqual([
    { gymId: 'gym-1', nickname: '门禁测试', phone: '', offset: 0 },
    { gymId: 'gym-1', nickname: '', phone: '13900001234', offset: 0 },
  ])
})

test('可编辑器械导航、保存蓝牙规则并查看广播名的协议偏好', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  const config: MachineNavigationConfig = {
    machineTypes: [{ code: 'ski', names: { 'zh-CN': '雪上训练', en: 'Ski Erg' }, sortOrder: 30, visible: true }],
    bleRules: [], resistanceDisabledPatterns: [],
    dictionaryLabels: { ski: '滑雪机' },
  }
  await page.route('**/admin/system/dictionary/machine-types', route => route.fulfill({ json: [] }))
  await page.route('**/admin/system/dictionary/regions', route => route.fulfill({ json: [] }))
  await page.route('**/admin/system/settings', route => route.fulfill({ json: { defaultGymTimezone: 'Asia/Shanghai' } }))
  await page.route('**/admin/system/machine-navigation', route => route.fulfill({ json: config }))
  await page.route('**/admin/system/machine-navigation/items/ski', route => {
    Object.assign(config.machineTypes[0], route.request().postDataJSON())
    return route.fulfill({ json: config })
  })
  await page.route('**/admin/system/machine-navigation/ble-rules', route => {
    config.bleRules.push({ ...route.request().postDataJSON(), id: 'new-rule' })
    return route.fulfill({ json: config })
  })
  await page.route('**/admin/system/machine-navigation/preview?*', route => route.fulfill({
    json: { matchedRules: config.bleRules, resistanceDisabled: false },
  }))

  await page.goto('/fit-best/system/catalog')
  await expect(page.getByRole('heading', { name: '器械类型', exact: true })).toBeVisible()
  await expect(page.getByText('省市区字典', { exact: true })).toHaveCount(0)
  await page.getByRole('menuitem', { name: '行政区划' }).click()
  await expect(page).toHaveURL(/catalog\/regions$/)
  await expect(page.getByRole('heading', { name: 'App 器械导航' })).toHaveCount(0)
  await expect(page.getByLabel('新建门店默认时区')).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'App 器械导航' }).click()
  await expect(page).toHaveURL(/\/system\/machine-navigation$/)
  await expect(page.getByText('省市区字典', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '禁用阻力调节' })).toHaveCount(0)
  await expect(page.getByRole('cell', { name: '雪上训练', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '编辑导航 滑雪机' }).click()
  await page.getByLabel('简体中文覆盖名称').clear()
  await page.getByLabel('英语').fill('Ski trainer')
  await page.getByLabel('导航排序').fill('5')
  const navigationSaved = page.waitForRequest('**/admin/system/machine-navigation/items/ski')
  await page.getByRole('button', { name: '保存导航' }).click()
  expect((await navigationSaved).postDataJSON()).toEqual({ names: { en: 'Ski trainer' }, sortOrder: 5, visible: true })
  await expect(page.getByRole('cell', { name: '滑雪机', exact: true })).toBeVisible()

  await page.getByRole('menuitem', { name: '蓝牙识别规则' }).click()
  await expect(page.getByRole('button', { name: '编辑导航 滑雪机' })).toHaveCount(0)
  await page.getByRole('button', { name: '新增规则' }).click()
  const dialog = page.getByRole('dialog', { name: '新增蓝牙规则' })
  const machineType = dialog.getByRole('combobox', { name: '器械类型' })
  await machineType.click()
  await machineType.press('Enter')
  await dialog.getByLabel('广播名规则').fill(' Kpower-00028\n\nkPOWER-test ')
  await dialog.getByLabel('优先级').fill('20')
  const ruleSaved = page.waitForRequest('**/admin/system/machine-navigation/ble-rules')
  await dialog.getByRole('button', { name: '保存规则' }).click()
  expect((await ruleSaved).postDataJSON()).toEqual({ machineType: 'ski', match: 'exact',
    patterns: ['Kpower-00028', 'kPOWER-test'], preferredProtocol: 'FTMS', priority: 20, enabled: true })
  await expect(dialog).toHaveCount(0)

  await page.getByLabel('设备广播名').fill('kPOWER-00028')
  await page.getByRole('button', { name: '检查已保存规则' }).click()
  await expect(page.getByText('滑雪机 · FTMS · 优先级 20（生效）')).toBeVisible()

  await page.getByRole('menuitem', { name: '门店默认设置' }).click()
  await expect(page).toHaveURL(/\/system\/gym-settings$/)
  await expect(page.getByRole('heading', { name: 'App 器械导航' })).toHaveCount(0)
  const timezone = page.getByLabel('新建门店默认时区')
  await expect(timezone).toHaveValue('Asia/Shanghai')
  await page.route('**/admin/system/settings', route => route.fulfill({ json: route.request().postDataJSON() }))
  await timezone.fill('Asia/Tokyo')
  const settingsSaved = page.waitForRequest('**/admin/system/settings')
  await page.getByRole('button', { name: '保存设置' }).click()
  expect((await settingsSaved).postDataJSON()).toEqual({ defaultGymTimezone: 'Asia/Tokyo' })
  await expect(page.getByText('门店设置已保存')).toBeVisible()
})

test('非平台管理员无法访问平台专属维护页面', async ({ page }) => {
  await useFixtureAccount(page, { ...platformAdmin, role: 'org_admin' })
  for (const path of ['catalog', 'machine-navigation', 'gym-settings', 'app-releases']) {
    await page.goto('/fit-best/system/' + path)
    await expect(page.getByText('无权访问此页面')).toBeVisible()
  }
  for (const name of ['器械类型', '行政区划', '蓝牙识别规则', '门店默认设置', 'iOS 版本发布', 'Android 版本发布']) {
    await expect(page.getByRole('menuitem', { name })).toHaveCount(0)
  }
})

test('账号创建表单提交组织、门店与菜单权限并展示一次性设密链接', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/system/organizations', route => route.fulfill({ json: [
    { id: 'org-1', name: '测试组织', status: 'active' },
  ] }))
  await page.route('**/admin/gyms', route => route.fulfill({ json: [
    { id: 'gym-1', orgId: 'org-1', name: '测试门店' },
  ] }))
  await page.route('**/admin/system/accounts', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [platformAdmin] })
    return route.fulfill({ json: { setupToken: 'dummy-link-credential', expiresAt: '2026-11-18T12:00:00.000Z' } })
  })

  await page.goto('/fit-best/system/accounts')
  await page.getByRole('button', { name: '新建账号' }).click()
  const form = page.getByRole('dialog', { name: '新建管理账号' })
  await form.getByLabel('姓名').fill('新建只读人员')
  await form.getByLabel('手机号').fill('13900000066')
  await form.getByLabel('门店').click()
  await page.getByText('测试门店', { exact: true }).click()
  const feedbackMenu = form.getByRole('switch', { name: '意见反馈菜单' })
  await expect(feedbackMenu).not.toBeChecked()
  await feedbackMenu.click()
  const submitted = page.waitForRequest(request => request.url().endsWith('/admin/system/accounts') && request.method() === 'POST')
  await form.getByRole('button', { name: '创建并生成设密链接' }).click()
  expect((await submitted).postDataJSON()).toMatchObject({
    name: '新建只读人员', phone: '13900000066', role: 'viewer', orgId: 'org-1', gymId: 'gym-1',
    feedbackManager: true,
  })
  const link = page.getByRole('dialog', { name: '一次性设密链接' })
  await expect(link.getByText(/\/fit-best\/setup#token=dummy-link-credential/)).toBeVisible()
})

const website: WebsiteContent = {
  seoTitle: 'FITBEST', seoDescription: '智能器械训练', heroHeadline: '懂你的训练',
  heroEmphasis: '着眼进步', heroDescription: '连接器械开始训练', heroImageAlt: '训练图片',
  heroImage: 'https://images.unsplash.com/test.jpg', productTitle: '产品', equipmentTitle: '器械',
  equipmentDescription: '有氧与力量', trainingTitle: '开始训练', treadmillTitle: '跑步机',
  hyroxTitle: 'HYROX', btweTitle: 'BTWE', downloadTitle: '下载', downloadDescription: '官方商店版',
  storeApple: 'https://apps.apple.com/cn/app/fitbest/id6448613913', storeGoogle: 'https://play.google.com/store/apps/details?id=com.fitbest.www',
  webUrl: '/fitbest/', hdUrl: '/fitbest-hd/', treadmillUrl: '/fitbest/#/train/treadmill', hyroxUrl: '/hyrox/#/train',
  btweUrl: '/btwe/#/train', supportEmail: 'support@example.test',
}

test('有发布权限的运营可以直接发布已保存草稿', async ({ page }) => {
  await useFixtureAccount(page, { ...platformAdmin, role: 'ops', sitePublisher: true })
  let version = 1
  await page.route('**/admin/system/website', route => route.fulfill({ json: {
    draft: { revision: version, content: website },
    versions: [{ version, publishedAt: '2026-11-18T09:00:00.000Z', publishedBy: null, restoredFrom: null }],
  } }))
  await page.route('**/admin/system/website/publications', route => {
    version += 1
    return route.fulfill({ json: { version } })
  })

  await page.goto('/fit-best/system/website')
  await expect(page.getByLabel('页面标题')).toBeDisabled()
  await expect(page.getByRole('button', { name: '保存草稿' })).toHaveCount(0)
  await page.getByRole('button', { name: '发布官网' }).click()
  const submitted = page.waitForRequest('**/admin/system/website/publications')
  await page.getByRole('button', { name: '确认发布' }).click()
  expect((await submitted).postDataJSON()).toEqual({ revision: 1 })
  await expect(page.getByText('已发布版本 2', { exact: true }).first()).toBeVisible()
})

test('官网草稿未保存时可取消离开并保留输入', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/system/website', route => route.fulfill({ json: { draft: { revision: 1, content: website }, versions: [] } }))
  await page.route('**/admin/users?*', route => route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } }))
  await page.goto('/fit-best/system/website')
  const title = page.getByLabel('页面标题')
  await title.fill('未保存的标题')
  await page.getByRole('menuitem', { name: '用户管理', exact: true }).click()
  const users = page.getByRole('menuitem', { name: '账号管理', exact: true })
  await users.click()
  const dialog = page.getByRole('dialog', { name: '离开官网编辑？' })
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(title).toHaveValue('未保存的标题')
  await users.click()
  await dialog.getByRole('button', { name: '放弃更改' }).click()
  await expect(page).toHaveURL(/\/users$/)
})

const areaPath = [
  { code: '440000', name: '广东省', level: 1, parentCode: null },
  { code: '440100', name: '广州市', level: 2, parentCode: '440000' },
  { code: '440106', name: '天河区', level: 3, parentCode: '440100' },
]
const org = { id: 'org-1', name: '测试组织', status: 'active' }
const gym = { id: 'gym-1', orgId: org.id, name: '天河门店', code: 'GZ-01', orgName: org.name,
  status: 'active', address: '体育路一号', districtCode: '440106', machineCount: 0, createdAt: '2026-11-18T00:00:00Z' }

test('门店编辑可回显原地址、清除或重新选择省市区', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/system/organizations', route => route.fulfill({ json: [org] }))
  await page.route('**/admin/system/dictionary/regions', route => route.fulfill({ json: areaPath }))
  await page.route('**/admin/gyms', route => route.fulfill({ json: [gym] }))
  await page.route('**/admin/gyms/gym-1', route => route.fulfill({ json: {} }))
  await page.goto('/fit-best/gyms')
  await expect(page.getByText('广东省 广州市 天河区 体育路一号')).toBeVisible()
  await page.getByRole('button', { name: '编辑' }).click()
  const form = page.getByRole('dialog')
  await expect(form.getByLabel('详细地址')).toHaveValue('体育路一号')
  await expect(form.getByText('时区', { exact: true })).toHaveCount(0)
  await form.locator('.ant-cascader').hover()
  await form.locator('.ant-select-clear').click()
  await form.getByLabel('省 / 市 / 区县').click()
  for (const region of areaPath) await page.getByRole('menuitemcheckbox', { name: region.name }).click()
  await form.getByLabel('详细地址').fill('体育路二号')
  const saved = page.waitForRequest(r => r.url().endsWith('/admin/gyms/gym-1') && r.method() === 'PATCH')
  await form.getByRole('button', { name: /保\s*存/ }).click()
  expect((await saved).postDataJSON()).toMatchObject({ address: '体育路二号', districtCode: '440106' })
})

test('独立型号入口、新建器械可省略或选择同组织门店', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/system/organizations', route => route.fulfill({ json: [org] }))
  await page.route('**/admin/system/dictionary/machine-types', route => route.fulfill({ json: [{ code: 'rower', label: '划船机', selectable: true }] }))
  await page.route('**/admin/machine-models', route => route.fulfill({ json: [
    { id: 'model-1', orgId: org.id, type: 'rower', model: 'R-01', brand: 'Fitbest', machineCount: 0 },
  ] }))
  await page.route('**/admin/gyms', route => route.fulfill({ json: [gym, { ...gym, id: 'other', orgId: 'org-2', name: '外部门店' }] }))
  await page.route('**/admin/machines', route => route.fulfill({ json: [] }))
  await page.goto('/fit-best/machine-models')
  await expect(page.getByRole('heading', { name: '器械型号' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'R-01' })).toBeVisible()
  await page.route('**/admin/machine-models/model-1', route => route.fulfill({ json: {} }))
  await page.getByRole('button', { name: /编\s*辑/ }).click()
  const editor = page.getByRole('dialog')
  await editor.getByLabel('型号名称').fill('R-02')
  const edited = page.waitForRequest(r => r.method() === 'PATCH' && r.url().endsWith('/admin/machine-models/model-1'))
  await editor.getByRole('button', { name: /确\s*定|OK/ }).click()
  expect((await edited).postDataJSON().model).toBe('R-02')
  await page.getByRole('menuitem', { name: '存量器械与 NFC' }).click()
  for (const assign of [false, true]) {
    await page.getByRole('button', { name: '新建器械' }).click()
    const form = page.getByRole('dialog')
    await form.getByLabel('型号', { exact: true }).click()
    await page.getByText(/划船机 · Fitbest R-01/).click()
    if (assign) {
      await form.getByLabel('门店', { exact: true }).click()
      await expect(page.getByText(/外部门店/)).toHaveCount(0)
      await page.getByText(/天河门店 · GZ-01/).click()
    }
    await form.getByLabel('序列号').fill(assign ? 'assigned' : 'unassigned')
    const created = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/admin/machines'))
    await form.getByRole('button', { name: /创\s*建/, exact: true }).click()
    const body = (await created).postDataJSON()
    expect(body.modelId).toBe('model-1')
    expect(body.gymId).toBe(assign ? 'gym-1' : undefined)
    await expect(form).toHaveCount(0)
  }
})

test('用户明细按活动分组，返回列表保留检索条件', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  const user = { id: 'user-1', nickname: '测试学员', status: 'active', createdAt: '2026-11-18',
    goals: { weeklySessions: 3, weeklyMinutes: 90 }, identities: [{ type: 'phone', identifier: '139****0001', verifiedAt: null }] }
  await page.route('**/admin/users?**', route => route.fulfill({ json: { items: [user], total: 1, page: 1, pageSize: 20 } }))
  await page.route('**/admin/users/user-1', route => route.fulfill({ json: { ...user, sessions: [], registrations: [], trainingRecords: [] } }))
  await page.route('**/admin/system/dictionary/machine-types', route => route.fulfill({ json: [] }))
  await page.goto('/fit-best/users')
  await page.getByLabel('搜索训练用户').fill('测试学员')
  await page.getByLabel('搜索训练用户').press('Enter')
  await page.getByRole('link', { name: '查看明细' }).click()
  await expect(page.getByText('账号资料')).toBeVisible()
  await expect(page.getByText('139****0001')).toBeVisible()
  await page.getByRole('tab', { name: /器械训练/ }).click()
  await expect(page.getByText('暂无器械训练')).toBeVisible()
  await page.getByRole('button', { name: '返回用户列表' }).click()
  await expect(page.getByLabel('搜索训练用户')).toHaveValue('测试学员')
  await expect(page.getByRole('menuitem', { name: '体测记录' })).toBeVisible()
  await page.getByRole('menuitem', { name: '训练管理' }).click()
  await expect(page.getByRole('menuitem', { name: '器械训练记录' })).toBeVisible()
})

test('数据字典可在选定市下新增区县', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/system/dictionary/machine-types', route => route.fulfill({ json: [] }))
  await page.route('**/admin/system/settings', route => route.fulfill({ json: { defaultGymTimezone: 'Asia/Shanghai' } }))
  await page.route('**/admin/system/dictionary/regions', route => route.fulfill({ json: areaPath }))
  await page.goto('/fit-best/system/catalog/regions')
  const province = page.getByRole('row', { name: /广东省/ })
  await province.locator('button.ant-table-row-expand-icon').click()
  await page.getByRole('row', { name: /广州市/ }).getByRole('button', { name: '新增区/县' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('地区编码').fill('440199')
  await form.getByLabel('地区名称').fill('测试区')
  const saved = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/dictionary/regions'))
  await form.getByRole('button', { name: /确\s*定|OK/ }).click()
  expect((await saved).postDataJSON()).toEqual({ code: '440199', name: '测试区', parentCode: '440100' })
})


test('门店预约规则支持多个入口并在周视图查看排班变化', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-07T08:00:00Z'))
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/me', route => route.fulfill({ json: platformAdmin }))
  await page.route('**/admin/assets/context', route => route.fulfill({ json: {} }))
  await page.route('**/admin/system/dictionary/regions', route => route.fulfill({ json: [] }))
  await page.route('**/admin/system/organizations', route => route.fulfill({ json: [] }))
  await page.route('**/admin/gyms', route => route.fulfill({ json: [
    { id: 'gym-1', name: '试点门店', orgName: '测试组织' },
  ] }))
  let saved = { enabled: false, deviceId: null as string | null, deviceIds: [] as string[], daysAhead: 7,
    cutoffMinutes: null as number | null, earlyMinutes: 0, businessStart: '00:00', businessEnd: '00:00', closedOnHolidays: false,
    weekly: [{ day: 1, start: '18:00', end: '18:45', capacity: 6 }],
    exceptions: [] as { date: string; closed: boolean; periods: unknown[] }[], closures: [] as unknown[] }
  const sections: (string | null)[] = []
  await page.route(/\/admin\/store-reservations\/gyms\/gym-1(?:\/|\?|$)/, route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/devices')) {
      return route.fulfill({ json: [{ id: 'front', name: '正门' }, { id: 'side', name: '侧门' }] })
    }
    if (url.pathname.endsWith('/closure')) {
      if (route.request().method() === 'GET') {
        expect(url.searchParams.get('start')).toBe('2026-12-09T12:10:00')
        expect(url.searchParams.get('end')).toBe('2026-12-09T13:10:00')
        return route.fulfill({ json: [] })
      }
      const closed = route.request().postDataJSON()
      expect(closed).toEqual({ start: '2026-12-09T12:10:00', end: '2026-12-09T13:10:00', reason: '维护演示' })
      saved.closures.push(closed)
      return route.fulfill({ json: { cancelled: 0, pending: 0 } })
    }
    if (url.pathname.endsWith('/schedule')) {
      const date = new Date((url.searchParams.get('week') || '2026-12-07') + 'T00:00:00Z')
      date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
      const week = date.toISOString().slice(0, 10)
      return route.fulfill({ json: { timezone: 'Asia/Shanghai', week, slots: week === '2026-12-07'
        ? [{ start: '2026-12-07T10:00:00Z', end: '2026-12-07T10:45:00Z', capacity: 6, booked: 2, remaining: 4, state: 'open' }] : [],
        holidays: saved.closedOnHolidays && week === '2026-12-28' ? ['2027-01-01'] : [] } })
    }
    if (url.pathname.includes('/date-exception/')) {
      const date = url.pathname.split('/').at(-1)!
      const method = route.request().method()
      const existing = saved.exceptions.find(item => item.date === date)
      if (method === 'GET') return route.fulfill({ json: {
        configured: Boolean(existing), closed: existing?.closed ?? false, holiday: false,
        periods: existing?.periods ?? (date === '2026-12-08'
          ? [{ start: '14:00', end: '15:00', capacity: 4 }]
          : saved.weekly.filter(item => item.day === 1).map(({ start, end, capacity }) => ({ start, end, capacity }))),
      } })
      saved.exceptions = saved.exceptions.filter(item => item.date !== date)
      if (method === 'PUT') saved.exceptions.push({ date, ...route.request().postDataJSON() })
      return route.fulfill({ json: saved })
    }
    if (route.request().method() === 'PUT') {
      const section = url.searchParams.get('section')
      sections.push(section)
      saved = { ...saved, ...route.request().postDataJSON() }
    }
    return route.fulfill({ json: saved })
  })

  await page.goto('/fit-best/gyms')
  await page.getByRole('link', { name: '预约规则', exact: true }).click()
  await expect(page).toHaveURL(/store-reservations\/rules\?gym=gym-1$/)
  const lead = page.getByRole('spinbutton', { name: '最晚预约提前分钟数' })
  await lead.fill('0')
  for (const [name, value] of [['营业开始时间', '10:00'], ['营业结束时间', '21:00']]) {
    const input = page.getByRole('textbox', { name, exact: true })
    await input.fill(value)
    await input.press('Tab')
  }
  const entrances = page.getByRole('combobox', { name: '预约入口设备' })
  await entrances.fill('正门')
  await page.getByText('正门', { exact: true }).click()
  await entrances.fill('侧门')
  await page.getByText('侧门', { exact: true }).click()
  await entrances.press('Escape')
  await page.getByRole('button', { name: '保存预约规则' }).click()
  await expect(page.getByText('已保存', { exact: true })).toBeVisible()
  expect(saved.deviceIds).toEqual(['front', 'side'])
  expect(saved.cutoffMinutes).toBe(0)
  expect([saved.businessStart, saved.businessEnd]).toEqual(['10:00', '21:00'])
  await expect(page.getByText('待验收', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: '预约入口验收' })).toHaveCount(0)

  await page.getByRole('menuitem', { name: '排班管理' }).click()
  const week = page.getByLabel('周排班视图', { exact: true })
  await expect(week.getByRole('region', { name: '周一 2026-12-07' })).toBeVisible()
  const clock = week.locator('.reservation-week-clock')
  await expect(clock.getByText('10:00', { exact: true })).toBeVisible()
  await expect(clock.getByText('21:00', { exact: true })).toBeVisible()
  await expect(clock.getByText('08:00', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '排班配置', exact: true }).click()
  const schedule = page.getByRole('dialog', { name: '排班配置' })
  await schedule.getByRole('button', { name: '全选', exact: true }).click()
  await schedule.getByRole('checkbox', { name: /节假日例外/ }).check()
  for (const day of ['周一', '周二', '周三', '周四', '周五', '周六', '周日']) {
    await expect(schedule.getByRole('checkbox', { name: day, exact: true })).toBeChecked()
  }
  await schedule.getByRole('button', { name: '添加时段' }).click()
  await expect(schedule.getByRole('textbox', { name: '时段 2 开始时间' })).toHaveValue('18:45')
  await expect(schedule.getByRole('textbox', { name: '时段 2 结束时间' })).toHaveValue('19:30')
  await expect(schedule.getByRole('spinbutton', { name: '时段 2 名额' })).toHaveValue('6')
  await schedule.getByRole('button', { name: /保\s*存/ }).click()
  await expect(week.getByRole('article', { name: /18:00–18:45 · 已预约 2 人 · 剩余 4 人/ }).getByText('2 / 4')).toBeVisible()
  expect(saved.closedOnHolidays).toBe(true)
  expect(saved.weekly).toEqual(Array.from({ length: 7 }, (_, i) => [
    { day: i + 1, start: '18:00', end: '18:45', capacity: 6 },
    { day: i + 1, start: '18:45', end: '19:30', capacity: 6 },
  ]).flat())

  await page.getByRole('button', { name: '日期例外', exact: true }).click()
  const exception = page.getByRole('dialog', { name: '日期例外' })
  const chosenDay = exception.getByRole('textbox', { name: '例外日期' })
  await expect(exception.getByRole('textbox', { name: '时段 1 开始时间' })).toHaveValue('18:00')
  await chosenDay.fill('2026-12-08')
  await chosenDay.press('Tab')
  await expect(exception.getByRole('textbox', { name: '时段 1 开始时间' })).toHaveValue('14:00')
  await chosenDay.fill('2026-12-07')
  await chosenDay.press('Tab')
  await expect(exception.getByRole('textbox', { name: '时段 1 开始时间' })).toHaveValue('18:00')
  await exception.getByRole('switch', { name: '时段 1 可预约' }).click()
  const ends = exception.getByRole('textbox', { name: '时段 2 结束时间' })
  await ends.fill('19:15')
  await ends.press('Tab')
  await exception.getByRole('spinbutton', { name: '时段 2 名额' }).fill('8')
  await exception.getByRole('button', { name: '添加时段' }).click()
  await expect(exception.getByRole('textbox', { name: '时段 3 开始时间' })).toHaveValue('19:15')
  await exception.getByRole('button', { name: /保\s*存/ }).click()
  await expect(exception).toBeHidden()
  const periods = [
    { start: '18:00', end: '18:45', capacity: 6, enabled: false },
    { start: '18:45', end: '19:15', capacity: 8 },
    { start: '19:15', end: '19:45', capacity: 8 },
  ]
  expect(saved.exceptions).toEqual([{ date: '2026-12-07', closed: false, periods }])
  await page.getByRole('button', { name: '日期例外', exact: true }).click()
  await expect(exception.getByRole('switch', { name: '时段 1 可预约' })).not.toBeChecked()
  await exception.getByRole('switch', { name: '全天不可预约' }).click()
  await exception.getByRole('button', { name: /保\s*存/ }).click()
  await expect(week.getByRole('region', { name: '周一 2026-12-07' }).getByText('全天不可预约').first()).toBeVisible()
  expect(saved.exceptions).toEqual([{ date: '2026-12-07', closed: true, periods }])
  await page.getByRole('button', { name: '日期例外', exact: true }).click()
  await expect(exception.getByRole('switch', { name: '全天不可预约' })).toBeChecked()
  await exception.getByRole('button', { name: '恢复常规排班', exact: true }).click()
  await expect(exception).toBeHidden()
  expect(sections).toEqual(['rules', 'schedule'])
  expect(saved.exceptions).toHaveLength(0)

  await page.getByRole('button', { name: '临时闭店', exact: true }).click()
  const closure = page.getByRole('dialog', { name: '临时闭店' })
  await closure.getByPlaceholder('开始时间', { exact: true }).fill('2026-12-09 12:10')
  await closure.getByPlaceholder('开始时间', { exact: true }).press('Tab')
  await closure.getByPlaceholder('结束时间', { exact: true }).fill('2026-12-09 13:10')
  await closure.getByPlaceholder('结束时间', { exact: true }).press('Tab')
  await closure.getByRole('textbox', { name: '闭店原因' }).fill('维护演示')
  await closure.getByRole('button', { name: '预览受影响预约' }).click()
  await expect(closure.getByText('受影响 0 笔预约')).toBeVisible()
  await closure.getByRole('button', { name: '确认闭店' }).click()
  await expect(week.getByLabel('临时闭店 2026-12-09T12:10:00 至 2026-12-09T13:10:00')).toBeVisible()
  for (const date of ['2026-12-14', '2026-12-21', '2026-12-28']) {
    await page.getByRole('button', { name: '下一周', exact: true }).click()
    await expect(page.getByLabel('当前周')).toContainText(date)
  }
  await expect(week.getByRole('region', { name: '周五 2027-01-01' }).getByText('法定节假日').first()).toBeVisible()
})

test('预约记录按提交条件查询，并以规范表单取消预约', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/me', route => route.fulfill({ json: platformAdmin }))
  await page.route('**/admin/assets/context', route => route.fulfill({ json: {} }))
  await page.route('**/admin/gyms', route => route.fulfill({ json: [
    { id: 'gym-1', name: '试点门店', orgName: '测试组织' },
  ] }))
  const filters: Array<string | null> = []
  let cancelled = false
  await page.route('**/admin/store-reservations/gyms/gym-1/bookings*', route => {
    const state = new URL(route.request().url()).searchParams.get('state')
    filters.push(state)
    const row = { id: 'reservation-1', nickname: '测试预约人', phone_hint: '139****0001', timezone: 'Asia/Shanghai',
      starts_at: '2026-12-07T10:00:00Z', ends_at: '2026-12-07T11:00:00Z', entrance_name: '正门',
      state: cancelled ? 'cancelled' : 'confirmed', door_state: 'active', face_state: 'active' }
    return route.fulfill({ json: state && state !== row.state ? [] : [row] })
  })
  await page.route('**/admin/store-reservations/reservation-1/cancel', route => {
    expect(route.request().postDataJSON()).toEqual({ reason: '门店协调取消', verifiedNoEntry: false })
    cancelled = true
    return route.fulfill({ json: {} })
  })

  await page.goto('/fit-best/store-reservations')
  const query = page.getByRole('combobox', { name: '预约状态' })
  await expect(page.getByText('测试预约人 · 139****0001')).toBeVisible()
  await query.click()
  await page.getByText('已取消', { exact: true }).click()
  expect(filters).toEqual([null])
  await page.getByRole('button', { name: '查询', exact: true }).click()
  await expect(page.getByText('暂无匹配的预约记录')).toBeVisible()
  await expect.poll(() => filters).toEqual([null, 'cancelled'])
  await page.getByRole('button', { name: '重置', exact: true }).click()
  await expect(page.getByRole('button', { name: '取消预约', exact: true })).toBeVisible()
  await expect.poll(() => filters).toEqual([null, 'cancelled', null])

  await page.getByRole('button', { name: '取消预约', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '取消预约' })
  await expect(dialog.getByText('2026-12-07 18:00 – 19:00')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '确认取消' })).toBeDisabled()
  await dialog.getByRole('textbox', { name: /处理理由/ }).fill('门店协调取消')
  await dialog.getByRole('button', { name: '确认取消' }).click()
  await expect(page.getByText('已登记取消及撤权处置')).toBeVisible()
  await expect(page.getByRole('cell', { name: '已取消', exact: true })).toBeVisible()
})

test('储物柜同步、资料修改、单箱操作与合并记录沿用同一箱号', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/me', route => route.fulfill({ json: platformAdmin }))
  await page.route('**/admin/gyms', route => route.fulfill({ json: [{ id: 'gym-1', name: '试点门店', orgName: '测试组织' }] }))
  const cabinet = { id: 'cabinet-1', name: '试点柜', device_key: '000000', enabled: false, verified: true,
    free_state: '0', contact: '门店值班', lockTelemetry: false, availableActions: ['OPEN'] }
  let synced = false
  await page.route('**/admin/lockers/gyms/gym-1?*', route => route.fulfill({ json: {
    mqttConfigured: true, vendorProtocol: true, writesConfigured: false, timezone: 'Asia/Shanghai',
    cabinets: [{ ...cabinet, online: synced, last_seen_at: synced ? '2026-12-02T07:00:00Z' : null }],
    boxes: synced ? [{ id: 'box-1', cabinet_id: cabinet.id, cabinet_name: cabinet.name, lock_no: 1,
      present: true, dedicated: true, vendor_box_name: '一号格', online: true, vendor_state: '0' }] : [],
  } }))
  await page.route('**/admin/lockers/gyms/gym-1/cabinets/cabinet-1', route => {
    expect(route.request().method()).toBe('PUT')
    const input = route.request().postDataJSON()
    expect(input).toEqual({ name: '试点柜', deviceKey: '000000', freeState: '0', contact: '新值班方式' })
    cabinet.contact = input.contact
    return route.fulfill({ status: 204 })
  })
  await page.route('**/admin/lockers/gyms/gym-1/cabinets/cabinet-1/sync', route => {
    synced = true
    return route.fulfill({ json: { connected: true, boxes: true, locks: false, state: true, records: true } })
  })
  await page.route('**/admin/lockers/gyms/gym-1/cabinets/cabinet-1/actions', route => {
    expect(route.request().method()).toBe('POST')
    const input = route.request().postDataJSON()
    expect(input).toMatchObject({ action: 'OPEN', locks: [1], note: '箱格管理 · 开箱' })
    return route.fulfill({ json: { requestId: input.requestId, state: 'acknowledged', vendorCode: 0 } })
  })
  await page.route('**/admin/lockers/gyms/gym-1/operations?*', route => {
    const search = new URL(route.request().url()).searchParams
    expect(search.get('cabinet')).toBe(cabinet.id)
    expect(search.get('box')).toBe('1')
    const common = { cabinet_id: cabinet.id, cabinet_name: cabinet.name, box_no: '1', occurred_at: '2026-12-02 15:00:00' }
    return route.fulfill({ json: { hasMore: false, items: [
      { ...common, source: 'storage', record_id: 'storage-1', kind: 'pickup', state: 'opened' },
      { ...common, source: 'device', record_id: 'record-1', kind: '存入', state: 'recorded' },
      { ...common, source: 'control', record_id: 'control-1', kind: 'OPEN', state: 'acknowledged' },
    ] } })
  })

  await page.goto('/fit-best/store-lockers')
  await page.getByRole('button', { name: '新增设备' }).click()
  const add = page.getByRole('dialog', { name: '新增设备' })
  await expect(add.getByText('Fitbest 专用锁号')).toHaveCount(0)
  await add.getByRole('button', { name: /取\s*消/ }).click()
  await page.getByRole('button', { name: '修改', exact: true }).click()
  const edit = page.getByRole('dialog', { name: '修改柜机' })
  await expect(edit.getByText('Fitbest 专用锁号')).toHaveCount(0)
  await edit.getByLabel('门店协助联系方式').fill('新值班方式')
  await edit.getByRole('button', { name: /保\s*存/ }).click()
  await expect(page.getByText('修改已保存')).toBeVisible()
  await page.getByRole('button', { name: '同步刷新' }).click()
  await expect(page.getByText('2026-12-02 15:00:00')).toBeVisible()
  await expect(page.getByRole('button', { name: '确认并开放存物' })).toBeDisabled()
  await page.getByRole('link', { name: '箱格管理' }).click()
  const box = page.getByRole('row').filter({ hasText: '一号格' })
  await expect(box.getByRole('button', { name: '锁定', exact: true })).toBeDisabled()
  await box.getByRole('button', { name: '开箱', exact: true }).click()
  await expect(page.getByText('试点柜 · 1 号箱 · 开箱 · 设备报告成功')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await box.getByRole('link', { name: '日志' }).click()
  await expect(page.getByRole('heading', { name: '柜机操作记录' })).toBeVisible()
  for (const evidence of ['Fitbest 存取', '柜机记录', '后台操作']) {
    await expect(page.getByText(evidence, { exact: true })).toBeVisible()
  }
})

test('会员可以先录卡，再通过已验证手机号关联 Fitbest 账号', async ({ page }) => {
  await useFixtureAccount(page, platformAdmin)
  await page.route('**/admin/me', route => route.fulfill({ json: platformAdmin }))
  await page.route('**/admin/door-access/gyms', route => route.fulfill({ json: [{ id: 'gym-xm', name: '厦门运动馆' }] }))
  await page.route('**/admin/door-access/user-options', route => route.fulfill({ json: [{
    userId: 'user-fixture', nickname: '训练昵称', phoneHint: '139****0300',
  }] }))
  const members: Array<Record<string, string | number | boolean | null>> = []
  await page.route('**/admin/door-access/gyms/gym-xm/members**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: members })
    const input = route.request().postDataJSON()
    if (route.request().url().endsWith('/status')) {
      members[0].enabled = input.enabled
      return route.fulfill({ json: members[0] })
    }
    const row = { id: 'member-1', enabled: members[0]?.enabled ?? true, name: input.name, card_no: input.cardNo, contact_phone: input.contactPhone,
      sport_preferences: input.phone ? '跑步、游泳' : null, habit_sessions: input.phone ? 3 : null, habit_minutes: input.phone ? 45 : null,
      user_id: input.phone ? 'user-fixture' : null, nickname: input.phone ? '训练昵称' : null,
      phone_hint: input.phone ? '139****0300' : null, face_id: null }
    members.splice(0, members.length, row)
    return route.fulfill({ json: row })
  })

  await page.goto('/fit-best/door-members')
  await page.getByRole('button', { name: '新建会员' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: '会员姓名' }).fill('试点会员')
  await dialog.getByRole('textbox', { name: '联系电话' }).fill('021-12345678')
  await dialog.getByRole('textbox', { name: '门禁卡号' }).fill('000735')
  await dialog.getByRole('button', { name: '保存会员' }).click()
  const member = page.getByRole('row').filter({ hasText: '试点会员' })
  await expect(member.getByRole('cell', { name: '000735' })).toBeVisible()
  await expect(member.getByRole('cell', { name: '未关联' })).toBeVisible()
  await expect(member.getByRole('cell', { name: '021-12345678' })).toBeVisible()

  await member.getByRole('button', { name: '编辑' }).click()
  await dialog.getByRole('button', { name: '选择用户' }).click()
  const picker = page.getByRole('dialog', { name: '关联用户', exact: true })
  await picker.getByLabel('手机号', { exact: true }).fill('13900000300')
  await picker.getByRole('button', { name: '查询', exact: true }).click()
  await picker.getByRole('button', { name: '选择', exact: true }).click()
  await expect(dialog.getByText('训练昵称 · 139****0300')).toBeVisible()
  await dialog.getByRole('button', { name: '保存会员' }).click()
  await expect(member.getByRole('cell', { name: '训练昵称 · 139****0300' })).toBeVisible()
  await expect(member.getByRole('cell', { name: '跑步、游泳 · 每周 3 次 · 每次 45 分钟' })).toBeVisible()

  await expect(member.getByText('已启用', { exact: true })).toBeVisible()
  await member.getByRole('button', { name: /^禁\s*用$/ }).click()
  await page.getByRole('button', { name: '确认禁用' }).click()
  await expect(member.getByText('已禁用', { exact: true })).toBeVisible()
  await member.getByRole('button', { name: /^启\s*用$/ }).click()
  await page.getByRole('button', { name: '确认启用' }).click()
  await expect(member.getByText('已启用', { exact: true })).toBeVisible()
})

test('模式模板按型号预览并保留力量动作版本', async ({page}) => {
  await useFixtureAccount(page,platformAdmin)
  await page.route('**/admin/me', route=>route.fulfill({json:platformAdmin}))
  const payload = {name:'坐姿胸推力量组',catalog_code:'K801',catalog_id:'model',catalog_name:'胸推',
    goal:'力量提升',goal_code:'strength',difficulty:'高手',difficulty_code:'advanced',
    training_category:'strength',sport:'strength',exercise_id:'press',exercise_name:'坐姿胸推',
    exercise_revision:1,public_visible:true,sets:[{by:'reps',min_reps:6,max_reps:10,rest_seconds:0,load:{kind:'kg',basis:'total'}}]}
  const entry = {id:'sample',revision:1,published_revision:1,status:'PUBLISHED',payload}
  await page.route('**/admin/system/equipment-content/modes',route=>route.fulfill({json:[entry]}))
  await page.route('**/admin/system/equipment-content/modes/sample',route=>route.fulfill({json:entry}))
  await page.goto('/fit-best/equipment-content/mode-templates')
  await page.getByRole('button',{name:payload.name}).click()
  const detail=page.getByRole('dialog')
  await expect(detail.getByText('坐姿胸推 · 1 组')).toBeVisible()
  await detail.getByRole('button',{name:/编\s*辑/}).click()
  const request=page.waitForRequest(r=>r.method()==='PUT')
  await page.getByRole('button',{name:'保存草稿'}).click()
  expect((await request).postDataJSON()).toMatchObject({action:'save',revision:1,payload})
})

test('地图场景五步编辑保留沿线标注和高程', async ({page}) => {
  await useFixtureAccount(page,platformAdmin)
  await page.route('**/admin/me', route=>route.fulfill({json:platformAdmin}))
  await page.route('https://server.arcgisonline.com/**',route=>route.abort())
  const payload = {name:'测试路线',sport:'running',goal:'运动表现',difficulty:'进阶',segment_m:100,
    points:[{longitude:121,latitude:32,meters:0,elevation:0},{longitude:121.01,latitude:32,meters:100,elevation:2}],
    associations:[],markers:[{name:'起跑点',start:0,end:0,type:'起点',note:'准备',images:[]}]}
  const entry={id:'test',revision:1,status:'PUBLISHED',published_revision:1,payload}
  await page.route('**/admin/system/map-scenes/**',route=>{
    const {pathname,search}=new URL(route.request().url())
    const data=pathname.endsWith('/test')?entry:pathname.endsWith('/dictionaries')?
      {training_goal:[],training_difficulty:[],route_scene_tag:[]}:search?{items:[entry],total:1}:entry
    return route.fulfill({json:data})
  })
  await page.goto('/fit-best/equipment-content/map-scenes')
  await page.getByRole('button',{name:/编\s*辑/}).click()
  const drawer=page.getByRole('dialog')
  for(let i=0;i<4;i++) await drawer.getByRole('button',{name:'下一步'}).click()
  await expect(drawer.getByText('测试路线').first()).toBeVisible()
  const saved=page.waitForRequest(r=>r.method()==='POST' && r.url().endsWith('/map-scenes/content'))
  await drawer.getByRole('button',{name:'保存草稿'}).click()
  expect((await saved).postDataJSON()).toMatchObject({expected_revision:1,payload})
})
