import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('A1 模式模板按有效时间切段，结束和离开均不写入训练记录', async ({ page }) => {
  const simulator = await readFile(new URL('../../rowing-console-simulator/treadmill-content.js', import.meta.url))
  await page.route('**/mode-runtime-fixture', route => route.fulfill({ contentType: 'text/html', body: [
    '<main><section id="screen"><div class="treadmill-main">设备登录</div></section></main>',
    '<script type="module">',
    'import { mountTreadmillContent } from "/mode-runtime.js";',
    'mountTreadmillContent(document.getElementById("screen"), "treadmill", true);',
    '</script>',
  ].join('\n') }))
  await page.route('**/mode-runtime.js', route => route.fulfill({ contentType: 'text/javascript', body: simulator }))
  let published = true
  await page.route('**/api/v1/equipment-content?machineType=treadmill', route => route.fulfill({ json: published ? [{
    id: 'mode-1', kind: 'MODE_TEMPLATE', title: '节奏跑', template: { mode_type:'continuous', stages: [
      { phase:'warmup', by:'time', target:2, intensity:{metric:'speed_kmh',min:5,max:5} },
      { phase:'work', by:'time', target:3, intensity:{metric:'incline_pct',min:3,max:3} },
    ] },
  }] : [] }))
  await page.clock.install()
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET' || ['media', 'image'].includes(request.resourceType())) writes.push(request.url())
  })
  await page.goto('/mode-runtime-fixture')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(button('模式模板')).toBeVisible()
  await expect(button('教练课程')).toHaveCount(0)
  await button('模式模板').click()
  await page.getByRole('button', { name: /节奏跑/ }).click()
  await expect(page.getByText('总时长 0:05')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: '主练' })).toContainText('3 % 坡度')
  await button('开始训练').click()
  await expect(page.locator('[data-mode-target]')).toContainText('热身 · 5 km/h')
  await button('暂停').click()
  const paused = await page.locator('[data-mode-time]').innerText()
  await page.clock.runFor(4000)
  await expect(page.locator('[data-mode-time]')).toHaveText(paused)
  published = false
  await button('继续训练').click()
  await page.clock.runFor(2200)
  await expect(page.locator('[data-mode-target]')).toContainText('主练 · 3 % 坡度')
  await button('结束训练').click()
  await expect(page.getByRole('status')).toContainText('训练已结束')
  await button('重新开始').click()
  await expect(page.getByRole('status')).toContainText('模板已下架')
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
