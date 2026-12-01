// Post-release smoke test. Use an isolated administrator and a unique tag for cleanup.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'

const { FITBEST_PROGRAM_QA_URL: url, FITBEST_PROGRAM_QA_PHONE: phone,
  FITBEST_PROGRAM_QA_PASSWORD: password, FITBEST_PROGRAM_QA_TAG: tag } = process.env
assert(url && phone && password && tag)
const site = new URL(url)
assert(site.origin === url && (url === 'https://cloud.thinkfiter.com' || ['127.0.0.1', 'localhost'].includes(site.hostname)))
assert(/^qa-[0-9]+-[0-9]+$/.test(tag))

const name = 'A1 程序验收 ' + tag
const browser = await chromium.launch({ channel: process.env.FITBEST_A1_E2E_BROWSER_CHANNEL || undefined })
const options = { baseURL: url, locale: 'zh-CN', serviceWorkers: 'block', viewport: { width: 1420, height: 950 } }

try {
  const ops = await browser.newPage(options)
  const guest = await browser.newPage(options)
  const guestRequests = []
  guest.on('request', request => {
    const endpoint = new URL(request.url())
    if (request.method() !== 'GET' || request.resourceType() === 'media' || endpoint.pathname.includes('/equipment-content/media')) {
      guestRequests.push(endpoint.pathname)
    }
  })
  const action = (label) => guest.getByRole('button', { name: label, exact: true })

  await ops.goto('/fit-best/login')
  await ops.getByPlaceholder('请输入手机号').fill(phone)
  await ops.getByPlaceholder('请输入密码').fill(password)
  await ops.getByRole('button', { name: /^登\s*录$/ }).click()
  await ops.waitForURL('**/fit-best/dashboard')
  await ops.goto('/fit-best/equipment-content')
  await ops.getByRole('tab', { name: '训练程序', exact: true }).click()
  await expect(ops.getByRole('tab', { name: '教练课程', exact: true })).toHaveCount(0)
  await ops.getByRole('button', { name: '新增训练程序', exact: true }).click()
  const dialog = ops.getByRole('dialog')
  await expect(dialog.locator('input[type=file]')).toHaveCount(0)
  await dialog.getByRole('textbox', { name: /^(?:\*\s*)?名称$/ }).fill(name)
  for (const [index, title] of ['热身', '加速'].entries()) {
    await dialog.getByRole('button', { name: '新增分段' }).click()
    await dialog.getByLabel('分段名称').nth(index).fill(title)
    await dialog.getByLabel('时长（秒）', { exact: true }).nth(index).fill(String(2 + index))
    await dialog.getByRole('spinbutton', { name: /^(?:\*\s*)?速度（km\/h）$/ }).nth(index).fill(String(index ? 9 : 5))
    await dialog.getByLabel('坡度（%）').nth(index).fill(String(index ? 3 : 0))
  }
  await expect(dialog.getByText('总时长 5 秒')).toBeVisible()
  const saved = ops.waitForResponse(response => response.request().method() === 'PUT'
    && response.url().includes('/equipment-content/entries/'))
  await dialog.getByRole('button', { name: '保存草稿', exact: true }).click()
  const saveResponse = await saved
  assert.equal(saveResponse.status(), 200)
  const entry = await saveResponse.json()
  assert.equal(entry.kind, 'PROGRAM')
  assert(entry.draft.mediaId == null && entry.draft.imageId == null)
  const row = ops.getByRole('row').filter({ hasText: name })
  await row.getByRole('button', { name: '预览草稿' }).click()
  await expect(dialog.getByText('总时长 5 秒')).toBeVisible()
  await expect(dialog.getByText('加速')).toBeVisible()
  await expect(dialog.locator('video, img')).toHaveCount(0)
  await dialog.getByRole('button', { name: '关闭' }).click()
  const directory = '/api/v1/equipment-content?machineType=treadmill'
  const cardFrom = async () => {
    const response = await guest.request.get(directory)
    assert.equal(response.status(), 200)
    return (await response.json()).find(card => card.id === entry.id)
  }
  async function publish(label) {
    await row.getByRole('button', { name: label }).click()
    const update = ops.waitForResponse(response => response.url().endsWith('/entries/' + entry.id + '/publication'))
    await ops.getByRole('button', { name: /^确\s*定$/ }).click()
    assert.equal((await update).status(), 200)
  }

  assert.equal(await cardFrom(), undefined)
  await publish(/^发\s*布$/)
  const card = await cardFrom()
  assert.equal(card.durationSeconds, 5)
  assert(card.videoUrl == null && card.imageUrl == null)
  for (const asset of ['video', 'image']) {
    const response = await guest.request.get('/api/v1/equipment-content/' + entry.id + '/' + asset)
    assert.equal(response.status(), 404)
  }

  await guest.clock.install()
  await guest.goto('/console/?device=FB-TM-001')
  await expect(action('教练课程')).toHaveCount(0)
  await action('训练程序').click()
  await guest.getByRole('button', { name: new RegExp(name) }).click()
  await expect(guest.getByText('总时长 0:05')).toBeVisible()
  await action('开始训练').click()
  await expect(guest.locator('[data-program-target]')).toContainText('热身 · 目标速度 5 km/h')
  await action('暂停').click()
  const countdown = await guest.locator('[data-program-time]').innerText()
  await guest.clock.runFor(5000)
  await expect(guest.locator('[data-program-time]')).toHaveText(countdown)
  await action('继续训练').click()
  await guest.clock.runFor(2200)
  await expect(guest.locator('[data-program-target]')).toContainText('加速 · 目标速度 9 km/h · 坡度 3%')
  await action('结束训练').click()
  await expect(guest.getByRole('status').filter({ hasText: '训练已结束' })).toBeVisible()
  await action('重新开始').click()
  await expect(guest.getByRole('status').filter({ hasText: '训练进行中' })).toBeVisible()
  await guest.clock.runFor(5200)
  await expect(guest.getByRole('status').filter({ hasText: '训练已完成' })).toBeVisible()
  assert.deepEqual(guestRequests, [])

  await publish(/^下\s*架$/)
  await action('返回列表').click()
  await expect(guest.getByRole('heading', { name: '训练程序', exact: true })).toBeVisible()
  await expect(guest.getByRole('button', { name: new RegExp(name) })).toHaveCount(0)
  assert.equal(await cardFrom(), undefined)
  console.log('Training program passed: admin draft, preview, publish, public A1 timing, pause, resume, finish and unpublish; no media or training writes.')
} finally {
  await browser.close()
}
