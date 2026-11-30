import assert from 'node:assert/strict'
import { appendFile } from 'node:fs/promises'
import { expect } from '@playwright/test'

export async function verifyManagedMedia({ ops, consolePage, tag, screenshot, videoFile, imageFile }) {
  const storageOrigin = process.env.FITBEST_A1_E2E_STORAGE_ORIGIN
  assert(storageOrigin, 'Set the origin of the isolated media storage')
  const isProduction = process.env.FITBEST_A1_E2E_PRODUCTION === 'true'
  const storage = new URL(storageOrigin)
  assert(isProduction ? storage.protocol === 'https:' : ['127.0.0.1', 'localhost'].includes(storage.hostname))
  assert.equal(storage.origin, storageOrigin)
  const title = name => 'A1 ' + tag + ' ' + name
  const catalog = '/api/v1/equipment-content?machineType=treadmill'
  let trainingWrites = 0
  const observe = request => {
    if (request.method() === 'POST' && /\/api\/v1\/(?:a1-acceptance\/)?sessions$/.test(new URL(request.url()).pathname)) {
      trainingWrites++
    }
  }
  consolePage.on('request', observe)
  const controls = ops.getByRole('dialog')
  const row = name => ops.getByRole('row').filter({ hasText: title(name) })
  const tab = name => ops.getByRole('tab', { name, exact: true }).click()
  async function upload(label, path) {
    const completed = ops.waitForResponse(r => r.url().endsWith('/complete')
      && r.url().includes('/equipment-content/media/'))
    const created = ops.waitForResponse(r => r.url().endsWith('/equipment-content/media')
      && r.request().method() === 'POST')
    await controls.getByLabel(label, { exact: true }).setInputFiles(path)
    const signed = await created
    assert(signed.ok(), 'Could not allocate QA media for upload')
    const { id } = await signed.json()
    if (process.env.FITBEST_A1_E2E_MEDIA_IDS) {
      assert(/^[0-9a-f-]{36}$/.test(id))
      await appendFile(process.env.FITBEST_A1_E2E_MEDIA_IDS, id + '\n')
    }
    const outcome = await completed
    assert(outcome.ok(), await outcome.text())
  }
  async function publish(name, active) {
    const button = row(name).getByRole('button', { name: active ? /^发\s*布$/ : /^下\s*架$/ })
    await button.click()
    const written = ops.waitForResponse(r => r.url().endsWith('/publication') && r.request().method() === 'POST')
    await ops.getByRole('button', { name: /^确\s*定$/ }).last().click()
    const result = await written
    assert(result.ok(), await result.text())
    await expect(row(name).getByRole('cell', { name: active ? '已发布' : '草稿', exact: true })).toBeVisible()
  }

  await ops.goto('/fit-best/equipment-content')
  await tab('教练')
  await ops.getByRole('button', { name: '新增教练', exact: true }).click()
  await controls.getByRole('textbox', { name: '名称' }).fill(title('教练'))
  await upload('上传教练头像', imageFile)
  await controls.getByRole('button', { name: '保存草稿', exact: true }).click()
  await expect(controls).toHaveCount(0)
  await publish('教练', true)

  const published = []
  for (const name of ['视频点播', '实景视频', '教练课程']) {
    await tab(name)
    await ops.getByRole('button', { name: '新增' + name, exact: true }).click()
    await controls.getByRole('textbox', { name: '名称' }).fill(title(name))
    if (name === '教练课程') {
      await controls.getByLabel('教练', { exact: true }).click()
      await ops.getByText(title('教练'), { exact: true }).last().click()
    }
    await upload('上传视频封面', imageFile)
    await upload('上传 MP4 视频', videoFile)
    await controls.getByLabel('视频时长（秒）').fill('8')
    for (const [index, segment] of ['热身', '加速'].entries()) {
      await controls.getByRole('button', { name: '新增分段' }).click()
      await controls.getByLabel('分段名称').nth(index).fill(segment)
      await controls.getByRole('spinbutton', { name: /^(?:\*\s*)?时长（秒）$/ }).nth(index).fill('4')
      await controls.getByRole('spinbutton', { name: /^(?:\*\s*)?速度（km\/h）$/ }).nth(index).fill(String(index ? 9 : 5))
      await controls.getByLabel('坡度（%）').nth(index).fill(String(index ? 3 : 0))
    }
    await controls.getByRole('button', { name: '保存草稿', exact: true }).click()
    await expect(controls).toHaveCount(0)
    await expect(row(name).getByRole('cell', { name: '草稿', exact: true })).toBeVisible()
    const before = await consolePage.request.get(catalog)
    assert(!(await before.json()).some(item => item.title === title(name)))
    await row(name).getByRole('button', { name: '预览草稿' }).click()
    const preview = controls.locator('video')
    await expect.poll(() => preview.evaluate(video => video.readyState)).toBeGreaterThan(0)
    assert.equal(new URL(await preview.evaluate(video => video.currentSrc)).origin, storageOrigin)
    await controls.getByRole('button', { name: '关闭' }).click()
    await publish(name, true)
    const response = await consolePage.request.get(catalog)
    const item = (await response.json()).find(item => item.title === title(name))
    assert(item && item.videoUrl.startsWith('/api/v1/equipment-content/')
      && item.imageUrl.startsWith('/api/v1/equipment-content/'))
    published.push({ name, item })
  }

  const player = consolePage.locator('.a1-content video')
  await consolePage.goto('/console/?device=FB-TM-001')
  async function play(name, item) {
    await consolePage.getByRole('button', { name, exact: true }).click()
    const card = consolePage.getByRole('button', { name: new RegExp(title(name)) })
    await expect.poll(() => card.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0)
    const signedMedia = consolePage.waitForResponse(r => {
      const url = new URL(r.url())
      return url.origin === storageOrigin && r.request().resourceType() === 'media'
        && url.searchParams.has('x-oss-signature') && [200, 206].includes(r.status())
    })
    await card.click()
    const asset = await signedMedia
    assert(asset.request().redirectedFrom()?.url().endsWith(item.videoUrl))
    await expect.poll(() => player.evaluate(video => video.readyState)).toBeGreaterThan(0)
    if (name === '实景视频') {
      await consolePage.getByRole('button', { name: '开始', exact: true }).click()
      await consolePage.getByRole('slider', { name: '模拟速度 km/h' }).evaluate(input => {
        input.value = '12'
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      assert.equal(await player.evaluate(video => video.playbackRate), 2)
    } else {
      await player.evaluate(video => { video.muted = true; return video.play() })
    }
    await expect.poll(() => player.evaluate(video => video.paused)).toBe(false)
    await player.evaluate(video => { video.currentTime = 5 })
    await expect(consolePage.locator('[data-targets]')).toContainText('加速 · 目标速度 9 km/h · 坡度 3%')
  }
  for (const { name, item } of published) await play(name, item)
  await screenshot(consolePage, '05-console-managed-media.png')

  for (const { name } of published) {
    await tab(name)
    await publish(name, false)
    await consolePage.getByRole('button', { name, exact: true }).click()
    await expect(consolePage.getByRole('button', { name: new RegExp(title(name)) })).toHaveCount(0)
    if (name === '视频点播') await play('教练课程', published.find(x => x.name === '教练课程').item)
  }
  consolePage.off('request', observe)
  assert.equal(trainingWrites, 0)
  console.log('A1: managed uploads, draft previews, published storage playback, segments and unpublish verified')
}
