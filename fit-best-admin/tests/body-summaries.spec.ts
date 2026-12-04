import { expect, test } from '@playwright/test'

for (const granted of [false, true]) {
  test(granted ? '身体摘要权限允许跨店查看并保留完整报告限制' : '同店无摘要权限时直达和菜单都不可见', async ({ page }) => {
    const actor = { id: 'staff', role: 'gym_admin', name: '甲店经办人', gymId: 'gym-a', bodySummaryViewer: granted }
    await page.addInitScript(data => {
      localStorage.setItem('fitbest_admin_token', 'summary-fixture')
      localStorage.setItem('fitbest_admin_info', JSON.stringify(data))
    }, actor)
    await page.route('**/admin/me', route => route.fulfill({ json: actor }))
    let reads = 0
    await page.route('**/admin/member-body-summaries**', route => {
      reads++
      return route.fulfill({ json: [
        { id: 'member-b', name: '体测会员', gym: '乙店', heightCm: 172, weightKg: 69, fatPercentage: 20, muscleKg: 30 },
      ] })
    })
    await page.goto('/fit-best/member-body-summaries')
    if (granted) {
      await expect(page.getByRole('menuitem', { name: '会员身体摘要' })).toBeVisible()
      const member = page.getByRole('row').filter({ hasText: '体测会员' })
      await expect(member.getByRole('cell', { name: '乙店' })).toBeVisible()
      await expect(member.getByRole('cell', { name: '69', exact: true })).toBeVisible()
      await page.goto('/fit-best/body-measurements')
    } else {
      await expect(page.getByRole('menuitem', { name: '会员身体摘要' })).toHaveCount(0)
      expect(reads).toBe(0)
    }
    await expect(page.getByText('无权访问此页面')).toBeVisible()
  })
}
