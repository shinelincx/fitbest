import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('A1 训练程序按有效时间切段，结束和离开均不写入训练记录', async ({ page }) => {
  const simulator = await readFile(new URL('../../rowing-console-simulator/treadmill-content.js', import.meta.url))
  await page.route('**/program-runtime-fixture', route => route.fulfill({ contentType: 'text/html', body: [
    '<main><section id="screen"><div class="treadmill-main">设备登录</div></section></main>',
    '<script type="module">',
    'import { mountTreadmillContent } from "/program-runtime.js";',
    'mountTreadmillContent(document.getElementById("screen"), "treadmill", true);',
    '</script>',
  ].join('\n') }))
  await page.route('**/program-runtime.js', route => route.fulfill({ contentType: 'text/javascript', body: simulator }))
  let published = true
  await page.route('**/api/v1/equipment-content?machineType=treadmill', route => route.fulfill({ json: published ? [{
    id: 'program-1', kind: 'PROGRAM', title: '节奏跑', durationSeconds: 5, segments: [
      { title: '热身', seconds: 2, speedKph: 5, inclinePercent: 0 },
      { title: '提速', seconds: 3, speedKph: 9, inclinePercent: 3 },
    ],
  }] : [] }))
  await page.clock.install()
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET' || ['media', 'image'].includes(request.resourceType())) writes.push(request.url())
  })
  await page.goto('/program-runtime-fixture')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(button('训练程序')).toBeVisible()
  await expect(button('教练课程')).toHaveCount(0)
  await button('训练程序').click()
  await page.getByRole('button', { name: /节奏跑/ }).click()
  await expect(page.getByText('总时长 0:05')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: '提速' })).toContainText('坡度 3%')
  await button('开始训练').click()
  await expect(page.locator('[data-program-target]')).toContainText('热身 · 目标速度 5 km/h')
  await button('暂停').click()
  const paused = await page.locator('[data-program-time]').innerText()
  await page.clock.runFor(4000)
  await expect(page.locator('[data-program-time]')).toHaveText(paused)
  published = false
  await button('继续训练').click()
  await page.clock.runFor(2200)
  await expect(page.locator('[data-program-target]')).toContainText('提速 · 目标速度 9 km/h')
  await button('结束训练').click()
  await expect(page.getByRole('status')).toContainText('训练已结束')
  await button('重新开始').click()
  await expect(page.getByRole('status')).toContainText('程序已下架')
  published = true
  await button('重新开始').click()
  await expect(page.getByRole('status')).toContainText('训练进行中')
  await page.clock.runFor(5200)
  await expect(page.getByRole('status')).toContainText('训练已完成')
  await button('返回列表').click()
  await expect(page.getByRole('button', { name: /节奏跑/ })).toBeVisible()
  await expect(page.locator('video')).toHaveCount(0)
  expect(writes).toEqual([])
})
