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
  if (type === 'email') await page.getByRole('button', { name: '邮箱', exact: true }).click()
  await page.locator(type === 'email' ? '#email' : '#phone').fill(target)
  const delivery = page.waitForResponse(response => response.url().endsWith('/' + type + '/send'))
  await page.getByRole('button', { name: '获取验证码', exact: true }).click()
  const delivered = await delivery
  assert.equal(delivered.status(), 200)
  const code = (await delivered.json()).devCode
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
  await expect(first.page.getByText('68.5 kg', { exact: true })).toBeVisible()
  await first.context.close()

  const second = await session()
  await second.page.goto(web.href + '#/login')
  await verify(second.page, 'sms', phone)
  await expect(second.page).toHaveURL(/#\/profile$/)
  await expect(second.page.getByText('68.5 kg', { exact: true })).toBeVisible()
  await second.page.getByRole('link', { name: '编辑健身资料' }).click()
  await expect(second.page.getByLabel('跑步', { exact: true })).toBeChecked()
  await second.context.close()
  console.log('PASS · 手机注册部分保存、返回会员卡、第二设备恢复')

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
  await third.page.getByRole('button', { name: '确认登录设备' }).click()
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
} finally {
  await browser.close()
}
