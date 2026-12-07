// Run against an isolated local Fitbest trainer/API with development verification codes enabled.
import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { firefox, expect as check } from '@playwright/test'

const expect = check.configure({ timeout: 25_000 })

const web = new URL(process.env.FITBEST_PROFILE_WEB)
const api = new URL(process.env.FITBEST_PROFILE_API)
for (const address of [web, api]) assert.ok(['localhost', '127.0.0.1'].includes(address.hostname))
const browser = await firefox.launch()
const phone = '139' + String(randomInt(10000000, 100000000))
const email = 'fitness-' + Date.now() + '@example.invalid'
const nextVerification = new Map()

async function session() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' })
  await context.route('**/fit-best/api/v1/**', async route => {
    const path = new URL(route.request().url())
    const target = new URL(path.pathname.replace(/^\/fit-best/, '') + path.search, api)
    await route.fulfill({ response: await route.fetch({ url: target.href }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(25_000)
  return { page, context }
}

async function verify(page, type, target) {
  const wait = (nextVerification.get(target) ?? 0) - Date.now()
  if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
  if (type === 'email') await page.getByRole('button', { name: '邮箱', exact: true }).click()
  await page.locator(type === 'email' ? '#email' : '#phone').fill(target)
  const delivery = page.waitForResponse(response => response.url().endsWith('/' + type + '/send'))
  await page.getByRole('button', { name: '获取验证码', exact: true }).click()
  const delivered = await delivery
  const receipt = await delivered.json()
  assert.equal(delivered.status(), 200, receipt.message)
  nextVerification.set(target, Date.now() + receipt.cooldown * 1000)
  const code = receipt.devCode
  assert.ok(code, 'Use an isolated development verification provider')
  await page.locator(type === 'email' ? '#email-code' : '#sms-code').fill(code)
  await page.locator('#auth-agreement').check()
  await page.getByRole('button', { name: '继续', exact: true }).click()
}

try {
  const first = await session()
  await first.page.goto(web.href + '#/profile/membership')
  await verify(first.page, 'sms', phone)
  await expect(first.page.getByRole('heading', { name: '完善健身资料' })).toBeVisible()
  await first.page.getByLabel('体重（kg）', { exact: true }).fill('68.5')
  await first.page.getByLabel('跑步', { exact: true }).check()
  await first.page.getByRole('button', { name: '保存资料' }).click()
  await expect(first.page).toHaveURL(/#\/profile\/membership$/)
  await first.page.goto(web.href + '#/profile')
  await first.page.getByRole('link', { name: '编辑资料', exact: true }).click()
  await expect(first.page.getByRole('button', { name: /体重（kg）.*68\.5/ })).toBeVisible()
  for (const name of ['体脂率', '肌肉量']) {
    await expect(first.page.getByLabel(name, { exact: true })).toHaveText('未测量')
    await expect(first.page.getByRole('button', { name: new RegExp(name) })).toHaveCount(0)
    for (const role of ['textbox', 'spinbutton']) {
      await expect(first.page.getByRole(role, { name: new RegExp(name) })).toHaveCount(0)
    }
  }
  await first.context.close()

  const second = await session()
  await second.page.goto(web.href + '#/login')
  await verify(second.page, 'sms', phone)
  await expect(second.page).toHaveURL(/#\/profile$/)
  await expect(second.page.getByRole('link', { name: '编辑健身资料' })).toHaveCount(0)
  await second.page.getByRole('link', { name: '编辑资料', exact: true }).click()
  await expect(second.page.getByRole('button', { name: /体重（kg）.*68\.5/ })).toBeVisible()
  await expect(second.page.getByLabel('跑步', { exact: true })).toBeChecked()
  await expect(second.page.getByLabel('体脂率', { exact: true })).toHaveText('未测量')
  await second.page.getByRole('button', { name: /每周运动次数/ }).click()
  const edit = second.page.getByRole('dialog', { name: '每周运动次数' })
  await edit.getByRole('textbox', { name: '每周运动次数' }).fill('4')
  await edit.getByRole('button', { name: '确定' }).click()
  const [result] = await Promise.all([
    second.page.waitForResponse(response => response.url().endsWith('/me') && response.request().method() === 'PATCH'),
    second.page.waitForResponse(response => response.url().endsWith('/me/body-summary') && response.ok()),
    second.page.getByRole('button', { name: '保存资料' }).click(),
  ])
  assert.equal(result.status(), 200)
  assert.deepEqual(result.request().postDataJSON(), { habitSessions: 4 })
  await second.page.reload()
  await expect(second.page.getByRole('button', { name: /每周运动次数.*4/ })).toBeVisible()
  await expect(second.page.getByRole('button', { name: /体重（kg）.*68\.5/ })).toBeVisible()
  await expect(second.page.getByLabel('跑步', { exact: true })).toBeChecked()
  await second.page.getByRole('button', { name: '返回' }).click()
  await second.page.getByRole('link', { name: /本周目标/ }).click()
  await expect(second.page.getByLabel('训练次数', { exact: true })).toHaveValue('')
  await second.page.getByLabel('训练次数', { exact: true }).fill('2')
  await second.page.getByRole('button', { name: '保存目标' }).click()
  await expect(second.page).toHaveURL(/#\/profile$/)
  await second.page.getByRole('link', { name: /本周目标/ }).click()
  await expect(second.page.getByLabel('训练次数', { exact: true })).toHaveValue('2')
  await second.page.getByRole('button', { name: '返回' }).click()
  await second.page.getByRole('link', { name: '体测记录', exact: true }).click()
  await expect(second.page.getByRole('heading', { name: '体测记录' })).toBeVisible()
  await expect(second.page.getByText('暂无体测记录')).toBeVisible()
  await second.page.goto(web.href + '#/profile/fitness')
  await expect(second.page).toHaveURL(/#\/profile\/edit$/)
  await expect(second.page.getByRole('button', { name: /每周运动次数.*4/ })).toBeVisible()
  await second.context.close()
  console.log('PASS · 手机注册部分保存、返回会员卡、统一页只读指标、第二设备独立修改并重开')

  const third = await session()
  const response = await third.page.request.post(new URL('/api/v1/auth/device-login/start', api).href,
    { data: { deviceName: '体测验收设备' } })
  assert.equal(response.status(), 200)
  const scan = await response.json()
  // Continue from the state emitted by the scanner after decoding this device challenge.
  await third.page.goto(web.href)
  await third.page.getByRole('button', { name: '扫码', exact: true }).waitFor()
  assert.match(scan.scanId, /^[a-f0-9]{32}$/)
  await third.page.evaluate(scanId => {
    const state = { key: 'decoded', idx: 1, usr: { deviceLoginScanId: scanId } }
    history.pushState(state, '', '#/login')
    window.dispatchEvent(new PopStateEvent('popstate', { state }))
  }, scan.scanId)
  await third.page.locator('#phone').waitFor()
  await verify(third.page, 'email', email)
  await expect(third.page.getByRole('heading', { name: '完善健身资料' })).toBeVisible()
  await third.page.getByRole('button', { name: '跳过，稍后填写' }).click()
  await expect(third.page.getByRole('dialog')).toContainText('体测验收设备')
  const [confirmed] = await Promise.all([
    third.page.waitForResponse(response => response.url().endsWith('/auth/device-login/confirm')),
    third.page.getByRole('button', { name: '确认登录设备' }).click(),
  ])
  assert.equal(confirmed.status(), 200)
  const poll = await third.page.request.post(new URL('/api/v1/auth/device-login/poll', api).href,
    { data: { scanId: scan.scanId, deviceSecret: scan.deviceSecret } })
  assert.equal((await poll.json()).status, 'signed_in')
  await third.context.close()
  const fourth = await session()
  await fourth.page.goto(web.href + '#/login')
  await verify(fourth.page, 'email', email)
  await expect(fourth.page).toHaveURL(/#\/profile$/)
  await fourth.context.close()
  console.log('PASS · 邮箱注册跳过、返回原设备并确认、第二设备保持已跳过')

  if (process.env.FITBEST_PROFILE_MEASURED_PHONE) {
    // The upgrade fixture owns a bound-device report with these measurements.
    const measured = await session()
    await measured.page.goto(web.href + '#/login')
    await verify(measured.page, 'sms', process.env.FITBEST_PROFILE_MEASURED_PHONE)
    await measured.page.getByRole('link', { name: '编辑资料', exact: true }).click()
    await expect(measured.page.getByRole('button', { name: /身高（cm）.*173\.5/ })).toBeVisible()
    await expect(measured.page.getByRole('button', { name: /体重（kg）.*69\.2/ })).toBeVisible()
    await expect(measured.page.getByLabel('体脂率', { exact: true })).toHaveText('23.8 %')
    await expect(measured.page.getByLabel('肌肉量', { exact: true })).toHaveText('32.3 kg')
    await expect(measured.page.getByRole('button', { name: /每周运动次数.*3/ })).toBeVisible()
    await expect(measured.page.getByRole('button', { name: /每次运动时长（分钟）.*45/ })).toBeVisible()
    for (const sport of ['跑步', '游泳']) await expect(measured.page.getByLabel(sport, { exact: true })).toBeChecked()
    if (process.env.FITBEST_PROFILE_SCREENSHOT) {
      await measured.page.getByText('登录成功', { exact: true }).waitFor({ state: 'hidden' })
      await measured.page.screenshot({ path: process.env.FITBEST_PROFILE_SCREENSHOT, fullPage: true })
      await measured.page.getByRole('checkbox', { name: '其他', exact: true }).scrollIntoViewIfNeeded()
      await measured.page.screenshot({ path: process.env.FITBEST_PROFILE_SCREENSHOT.replace(/\.png$/, '-habits.png') })
    }
    await measured.page.getByRole('button', { name: '返回' }).click()
    await measured.page.getByRole('link', { name: '体测记录', exact: true }).click()
    await measured.page.getByRole('link').filter({ hasText: /71\.5/ }).click()
    await expect(measured.page.getByRole('heading', { name: '体测详情' })).toBeVisible()
    await expect(measured.page.getByText('71.5', { exact: true })).toBeVisible()
    await measured.context.close()
    console.log('PASS · 已绑定设备测量后的统一资料及两个只读指标')
  }
  if (process.env.FITBEST_PROFILE_PENDING_PHONE) {
    // This pending-registration fixture already has a device-measured weight beyond the manual-entry range.
    const pending = await session()
    await pending.page.goto(web.href + '#/login')
    await verify(pending.page, 'sms', process.env.FITBEST_PROFILE_PENDING_PHONE)
    const weight = pending.page.getByLabel('体重（kg）', { exact: true })
    await expect(weight).toHaveValue('350')
    await weight.fill('351')
    await pending.page.getByRole('button', { name: '保存资料' }).click()
    await expect(weight).toBeFocused()
    await weight.fill('350')
    await pending.page.getByLabel('每次运动时长（分钟）', { exact: true }).fill('35')
    const saved = pending.page.waitForResponse(response => response.url().endsWith('/me') && response.request().method() === 'PATCH')
    await pending.page.getByRole('button', { name: '保存资料' }).click()
    const result = await saved
    assert.equal(result.status(), 200)
    assert.deepEqual(result.request().postDataJSON(), { fitnessSetup: 'saved', habitMinutes: 35 })
    await pending.page.getByRole('link', { name: '编辑资料', exact: true }).click()
    await expect(pending.page.getByRole('button', { name: /体重（kg）.*350/ })).toBeVisible()
    await expect(pending.page.getByRole('button', { name: /每次运动时长（分钟）.*35/ })).toBeVisible()
    await pending.context.close()
    console.log('PASS · 已有设备测量的注册引导能独立保存习惯，手填体重仍校验范围')
  }
} finally {
  await browser.close()
}
