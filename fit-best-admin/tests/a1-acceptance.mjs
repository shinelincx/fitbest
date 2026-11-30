// Run against an isolated Fitbest deployment with two A1 acceptance accounts, an admin, and FB-TM-001.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { verifyManagedMedia } from './a1-media-acceptance.mjs'

const origin = process.env.FITBEST_A1_E2E_URL
const leaderAccount = process.env.FITBEST_A1_E2E_LEADER
const memberAccount = process.env.FITBEST_A1_E2E_MEMBER
const password = process.env.FITBEST_A1_E2E_PASSWORD
const adminPhone = process.env.FITBEST_A1_E2E_ADMIN_PHONE
const adminPassword = process.env.FITBEST_A1_E2E_ADMIN_PASSWORD || password
const output = process.env.FITBEST_A1_E2E_EVIDENCE
for (const value of [origin, leaderAccount, memberAccount, password, adminPhone]) assert(value, 'Missing A1 E2E configuration')
const production = process.env.FITBEST_A1_E2E_PRODUCTION === 'true'
assert(production ? origin === 'https://cloud.thinkfiter.com' : ['127.0.0.1', 'localhost'].includes(new URL(origin).hostname),
  'Select the isolated local deployment or explicitly enable the Fitbest production acceptance run')
if (output) await mkdir(output, { recursive: true })

const browser = await chromium.launch({ channel: process.env.FITBEST_A1_E2E_BROWSER_CHANNEL || undefined })
const makeContext = (options) => browser.newContext({ baseURL: origin, locale: 'zh-CN', serviceWorkers: 'block', ...options })
const ok = async (response) => {
  assert(response.ok(), response.status() + ' ' + await response.text())
  return response.json()
}
const screenshot = (page, name) => output && page.screenshot({ path: join(output, name), fullPage: true })
const userHeaders = (tokens) => ({ Authorization: 'Bearer ' + tokens.accessToken })
const tag = process.env.FITBEST_A1_E2E_TAG || Date.now().toString().slice(-7)
assert(/^[a-zA-Z0-9-]+$/.test(tag), 'Use a unique alphanumeric QA tag')
const distanceTitle = 'A1 距离验收 ' + tag
const countTitle = 'A1 次数验收 ' + tag
const a1Path = '/console/?device=FB-TM-001'

try {
  const consoleContext = await makeContext({ viewport: { width: 1365, height: 980 } })
  const consolePage = await consoleContext.newPage()
  const opsContext = await makeContext({ viewport: { width: 1450, height: 960 } })
  const ops = await opsContext.newPage()
  await ops.goto('/fit-best/login')
  await ops.getByPlaceholder('请输入手机号').fill(adminPhone)
  await ops.getByPlaceholder('请输入密码').fill(adminPassword)
  await ops.getByRole('button', { name: /^登\s*录$/ }).click()
  await ops.waitForURL('**/fit-best/dashboard')
  const phone = async (account) => {
    const cx = await makeContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true })
    const tokens = await ok(await cx.request.post('/api/v1/auth/password/login', { data: { account, password } }))
    await cx.addInitScript((pair) => {
      if (!localStorage.getItem('fitbest:access')) {
        localStorage.setItem('fitbest:access', pair.accessToken)
        localStorage.setItem('fitbest:refresh', pair.refreshToken)
      }
    }, tokens)
    const page = await cx.newPage()
    await page.goto('/fitbest/')
    const user = await ok(await cx.request.get('/api/v1/me', { headers: userHeaders(tokens) }))
    return { page, cx, tokens, user }
  }
  const leader = await phone(leaderAccount)
  const member = await phone(memberAccount)
  const button = (name) => consolePage.getByRole('button', { name, exact: true })
  const notice = (text) => expect(consolePage.getByRole('status').filter({ hasText: text }).first()).toBeVisible()
  const scan = async ({ page, user }) => {
    await consolePage.bringToFront()
    await button('生成登录二维码').click()
    const canvas = consolePage.locator('canvas[role=img]')
    await expect(canvas).toBeVisible()
    const image = await canvas.evaluate((node) => node.toDataURL())
    await page.bringToFront()
    await page.evaluate((src) => {
      navigator.mediaDevices.getUserMedia = async () => {
        const image = new Image()
        image.src = src
        await image.decode()
        const camera = document.createElement('canvas')
        camera.width = 640
        camera.height = 480
        const drawing = camera.getContext('2d')
        drawing.fillStyle = '#fff'
        drawing.fillRect(0, 0, 640, 480)
        drawing.imageSmoothingEnabled = false
        drawing.drawImage(image, 180, 100, 280, 280)
        const stream = camera.captureStream(10)
        const timer = setInterval(() => {
          if (!stream.active) clearInterval(timer)
          else drawing.drawImage(image, 180, 100, 280, 280)
        }, 100)
        return stream
      }
    }, image)
    await page.getByRole('button', { name: '扫码', exact: true }).click()
    await page.getByRole('button', { name: '确认登录设备', exact: true }).click({ timeout: 12000 })
    await expect(consolePage.locator('[data-user]')).toHaveText(user.nickname, { timeout: 10000 })
    await consolePage.bringToFront()
  }
  const logout = async () => {
    await button('设备登录').click()
    await button('退出登录').click()
    await notice('已退出登录')
  }
  const local = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
  const create = async (title, metric, privateGroup, startsAt) => {
    await button('创建挑战').click()
    await consolePage.getByLabel('挑战名称').fill(title)
    await consolePage.getByLabel('计分指标').selectOption(metric)
    if (metric === 'count') await consolePage.getByLabel('挑战类型').selectOption('race')
    await consolePage.getByLabel('公开性').selectOption(String(privateGroup))
    await consolePage.getByLabel('开始时间（本地）').fill(local(startsAt))
    const response = consolePage.waitForResponse(r => r.url().endsWith('/api/v1/challenges') && r.request().method() === 'POST')
    await button('保存挑战').click()
    const item = await ok(await response)
    await expect(consolePage.getByRole('heading', { name: title, exact: true })).toBeVisible()
    return item
  }

  const videoFile = process.env.FITBEST_A1_E2E_VIDEO
  const imageFile = process.env.FITBEST_A1_E2E_IMAGE
  if (videoFile || imageFile) {
    assert(videoFile && imageFile, 'Both media fixtures are required')
    const forbidden = await leader.cx.request.get('/api/v1/admin/system/equipment-content',
      { headers: userHeaders(leader.tokens) })
    assert([401, 403].includes(forbidden.status()))
    await verifyManagedMedia({ ops, consolePage, tag, screenshot, videoFile, imageFile })
  }
  console.log('A1: verifying the public simulator and a real mobile QR scan')
  await consolePage.goto(a1Path)
  await button('训练闭环验收').click()
  await expect(consolePage.getByText('请先用 Fitbest 手机端扫码登录。')).toBeVisible()
  await button('前往设备登录').click()
  await scan(leader)
  await button('挑战管理').click()

  const startsAt = new Date(Date.now() + (production ? 45000 : 20000))
  const distance = await create(distanceTitle, 'distance', false, startsAt)
  const count = await create(countTitle, 'count', true, startsAt)
  await button('编辑挑战').click()
  await consolePage.getByLabel('简介').fill('次数验收与私人团权限')
  await button('保存挑战').click()
  await expect(consolePage.getByText('次数验收与私人团权限', { exact: true })).toBeVisible()
  await expect(consolePage.getByText('私人通关码 · ' + count.code, { exact: true })).toBeVisible()
  console.log('A1: created public distance and private count challenges in the console')

  await button('训练闭环验收').click()
  await expect(button('开始模拟训练')).toBeVisible()
  const waitForStart = new Date(distance.startsAt).getTime() - Date.now() + 300
  if (waitForStart > 0) await new Promise(resolve => setTimeout(resolve, waitForStart))
  const clock = new Date()
  await consolePage.clock.install({ time: clock })
  await consolePage.clock.pauseAt(new Date(clock.getTime() + 300))
  await button('开始模拟训练').dispatchEvent('click')
  await consolePage.clock.fastForward(30000)
  await button('暂停训练').dispatchEvent('click')
  const metrics = consolePage.locator('[data-workout-metrics]')
  const paused = await metrics.textContent()
  await consolePage.clock.fastForward(30000)
  await expect(metrics).toHaveText(paused)
  await button('恢复训练').dispatchEvent('click')
  await consolePage.clock.fastForward(30000)
  await button('结束训练').dispatchEvent('click')
  await expect(metrics).toHaveText('1:00 · 100 米 · 6 km/h · 5 kcal')
  await screenshot(consolePage, '01-console-workout.png')
  await consoleContext.setOffline(true)
  await button('保存训练').dispatchEvent('click')
  await notice('训练已保存到本机，待同步')
  const savePath = '**/api/v1/a1-acceptance/sessions'
  let original
  let workoutPayload
  let instrumentToken
  let finishUpload
  const serverSaved = new Promise(resolve => { finishUpload = resolve })
  await consolePage.route(savePath, async route => {
    instrumentToken = route.request().headers().authorization
    workoutPayload = route.request().postDataJSON()
    const response = await route.fetch()
    original = await ok(response)
    await route.abort('failed')
    finishUpload()
  }, { times: 1 })
  await consoleContext.setOffline(false)
  await Promise.race([serverSaved, new Promise((_, reject) => setTimeout(() => reject(Error('No reconnect upload')), 15000))])
  assert.equal(original.durationSec, 60)
  assert.equal(original.distanceM, 100)
  assert.equal(original.clientPlatform, 'console')
  assert.equal(original.a1Acceptance, true)
  await notice('需重试')
  await consolePage.clock.setSystemTime(new Date())
  await consolePage.clock.resume()

  // A reload requires a fresh instrument login. The second user cannot inherit the first user's queue.
  await consolePage.reload()
  await scan(member)
  await button('训练闭环验收').click()
  await expect(button('开始模拟训练')).toBeVisible()
  await expect(button('重试同步')).toBeHidden()
  assert.equal((await ok(await member.cx.request.get('/api/v1/sessions?range=all',
    { headers: userHeaders(member.tokens) }))).items.some(item => item.id === original.id), false)
  await button('挑战管理').click()
  await consolePage.getByLabel('六位通关码').fill(count.code)
  await button('加入私人挑战').click()
  await expect(consolePage.getByRole('heading', { name: countTitle, exact: true })).toBeVisible()
  await expect(consolePage.getByRole('list', { name: '挑战排行' }).getByText(/第 1 名 · .* · 1/)).toBeVisible()
  await button('公开挑战').click()
  await button(distanceTitle).click()
  await button('加入挑战').click()
  await expect(consolePage.getByRole('list', { name: '挑战排行' }).getByText(/第 1 名 · .* · 100/)).toBeVisible()
  await logout()

  console.log('A1: reconnect, lost reply, reload and account switch proven; retrying as the original user')
  const retryResponse = consolePage.waitForResponse(r => r.url().endsWith('/api/v1/a1-acceptance/sessions') && r.request().method() === 'POST')
  await scan(leader)
  const retry = await ok(await retryResponse)
  assert.equal(retry.id, original.id)
  await button('训练闭环验收').click()
  await expect(button('开始模拟训练')).toBeVisible()
  await expect(button('重试同步')).toBeHidden()
  await button('挑战管理').click()
  await button('我的挑战').click()
  await button(distanceTitle).click()
  await expect(consolePage.getByText(/我的进度 · 100 \/ 100/)).toBeVisible()
  await screenshot(consolePage, '02-console-score.png')
  const scores = await ok(await leader.cx.request.get('/api/v1/challenges/' + count.id,
    { headers: userHeaders(leader.tokens) }))
  assert.equal(scores.standings.find(row => row.userId === leader.user.id).score, 1)

  const mine = await ok(await leader.cx.request.get('/api/v1/sessions?range=all', { headers: userHeaders(leader.tokens) }))
  assert.equal(mine.items.filter(item => item.clientId === workoutPayload.trainingId).length, 1)
  assert.equal(mine.items.find(item => item.id === original.id).machineSerialNo, 'FB-TM-001')
  const weekly = await ok(await leader.cx.request.get('/api/v1/stats/weekly', { headers: userHeaders(leader.tokens) }))
  assert.equal(weekly.totals.sessions, 0)

  await leader.page.goto('/fitbest/#/records')
  const mobileCard = leader.page.getByRole('button').filter({ hasText: 'A1 模拟验收' }).filter({ hasText: '100 m' }).first()
  await expect(mobileCard).toContainText('60 秒')
  await mobileCard.click()
  await expect(leader.page.getByText(/FB-TM-001 · 结束时间/)).toBeVisible()
  await screenshot(leader.page, '03-mobile-record.png')

  const defaultQuery = ops.waitForResponse(r => r.url().includes('/api/v1/admin/sessions?') && !r.url().includes('a1Acceptance='))
  await ops.goto('/fit-best/sessions')
  const defaultRows = await ok(await defaultQuery)
  assert(!defaultRows.items.some(row => row.id === original.id))
  await ops.getByPlaceholder('用户 ID').fill(leader.user.id)
  await ops.getByPlaceholder('器械 ID').fill(original.machineId)
  await ops.getByRole('checkbox', { name: '仅 A1 模拟验收' }).check()
  const query = ops.waitForResponse(r => r.url().includes('/api/v1/admin/sessions?') && r.url().includes('a1Acceptance=true'))
  await ops.getByRole('button', { name: /查\s*询/ }).click()
  const adminRows = await ok(await query)
  assert.equal(adminRows.items.filter(row => row.id === original.id).length, 1)
  const adminRow = ops.getByRole('row').filter({ hasText: 'FB-TM-001' }).filter({ hasText: '100 m' }).first()
  await expect(adminRow.getByText('A1 模拟验收', { exact: true })).toBeVisible()
  await expect(adminRow.getByText('60 秒', { exact: true })).toBeVisible()
  await screenshot(ops, '04-ops-record.png')

  console.log('A1: same saved ID in instrument response, mobile history and admin browser query')
  await leader.page.getByRole('button', { name: '删除这条记录', exact: true }).click()
  const modal = leader.page.getByRole('alertdialog')
  await modal.getByRole('button', { name: '确认删除' }).click()
  await expect(mobileCard).toBeHidden()
  await button('刷新挑战').click()
  await expect(consolePage.getByText(/我的进度 · 0 \/ 100/)).toBeVisible()
  const rejected = await consoleContext.request.post('/api/v1/a1-acceptance/sessions', {
    headers: userHeaders(leader.tokens), data: workoutPayload,
  })
  assert.equal(rejected.status(), 410)
  const restored = await leader.cx.request.post('/api/v1/sessions/restore', {
    headers: { ...userHeaders(leader.tokens), 'Idempotency-Key': workoutPayload.trainingId },
    data: { machineType: 'treadmill', durationSec: 60, distanceM: 100, calories: 5 },
  })
  assert.equal(restored.status(), 410)

  await button('我创建的').click()
  await button(countTitle).click()
  await expect(consolePage.getByText(/我的进度 · 0 · 第/)).toBeVisible()
  consolePage.once('dialog', dialog => dialog.accept())
  await button('移出成员').click()
  await expect(consolePage.getByRole('list', { name: '挑战排行' }).getByText(member.user.nickname, { exact: false })).toBeHidden()
  consolePage.once('dialog', dialog => dialog.accept())
  await button('删除挑战').click()
  await expect(button(countTitle)).toBeHidden()
  assert(instrumentToken, 'Instrument upload used a login session')
  console.log(JSON.stringify({ sessionId: original.id, trainingId: workoutPayload.trainingId, device: 'FB-TM-001',
    activeSeconds: 60, distanceMeters: 100, countScore: 1, replaySameId: true,
    deletedReplay: rejected.status(), deletedBackupRestore: restored.status() }))
} finally {
  await browser.close()
}
