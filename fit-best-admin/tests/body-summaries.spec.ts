import { expect, test } from '@playwright/test'

for (const granted of [true, false]) {
  test(granted ? '账号管理跨门店查看身体与健身资料，完整报告仍受限' : '无授权直达资料标签时只显示账号列表', async ({ page }) => {
    const actor = { id: 'staff', role: 'gym_admin', name: '甲店经办人', gymId: 'gym-a', bodySummaryViewer: granted }
    await page.addInitScript(data => {
      localStorage.setItem('fitbest_admin_token', 'profile-fixture')
      localStorage.setItem('fitbest_admin_info', JSON.stringify(data))
    }, actor)
    await page.route('**/admin/me', route => route.fulfill({ json: actor }))
    await page.route('**/admin/assets/context', route => route.fulfill({ json: {} }))
    await page.route('**/admin/users?*', route => route.fulfill({ json: { items: [], total: 0 } }))
    let reads = 0
    await page.route('**/admin/users/body-and-fitness**', route => {
      reads++
      if (!actor.bodySummaryViewer) return route.fulfill({ status: 403, json: { message: '查看权限已撤销' } })
      return route.fulfill({ json: [{
        id: 'user-b', nickname: '乙店账号', heightCm: 172, weightKg: 69, fatPercentage: 20, muscleKg: 30,
        birthDate: '1987-02-12', gender: 'female', sportPreferences: ['游泳', '跑步'], habitSessions: 3, habitMinutes: 45,
      }] })
    })

    await page.goto(granted ? '/fit-best/users' : '/fit-best/users?view=body-and-fitness')
    await expect(page.getByRole('heading', { name: '账号管理' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: '会员身体摘要' })).toHaveCount(0)
    const tab = page.getByRole('tab', { name: '身体与健身资料' })
    if (granted) {
      await tab.click()
      const row = page.getByRole('row').filter({ hasText: '乙店账号' })
      await expect(row.getByRole('cell', { name: '69', exact: true })).toBeVisible()
      await expect(row).toContainText('跑步')
      await expect(row.getByRole('cell', { name: '45', exact: true })).toBeVisible()
      await expect(page).toHaveURL(/view=body-and-fitness/)
      actor.bodySummaryViewer = false
      const search = page.getByLabel('按账号昵称或用户 ID 查询')
      await search.fill('乙店')
      await search.press('Enter')
      await expect(row).toHaveCount(0)
      await expect(tab).toHaveCount(0)
      await page.goto('/fit-best/body-measurements')
      await expect(page.getByText('无权访问此页面')).toBeVisible()
    } else {
      await expect(tab).toHaveCount(0)
      await expect(page.getByRole('button', { name: '导出' })).toBeVisible()
      expect(reads).toBe(0)
    }
  })
}
