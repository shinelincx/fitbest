/* Invoked by DoorAccessPostgresTest with FITBEST_MEMBERSHIP_BROWSER=true after both web builds. */
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const phase = process.argv[2]
const fixture = JSON.parse(process.env.FITBEST_MEMBERSHIP_FIXTURE)
const target = new URL(fixture.api)
if (target.hostname !== '127.0.0.1' || !['issue','verify'].includes(phase)) throw new Error('Expected a local integration test')
const servers = []
let browser
async function site(root, base) {
  const server = await preview({ root:fileURLToPath(new URL(root,import.meta.url)), base, configFile:false, logLevel:'error', preview:{
    host:'127.0.0.1', port:0, proxy:{
      '/fit-best/api': {target:target.origin,changeOrigin:true,rewrite:path => path.replace(/^\/fit-best/,'')},
    },
  } })
  servers.push(server)
  return 'http://127.0.0.1:' + server.httpServer.address().port + base
}
const product = '会员验收三次卡'
const logs = []
async function shot(page,name) {
  const dir = process.env.FITBEST_MEMBERSHIP_SCREENSHOTS
  if (dir) {
    await mkdir(dir,{recursive:true})
    await page.screenshot({path:join(dir,name+'.png'),fullPage:true})
  }
}

try {
  const officeURL = await site('../','/fit-best/')
  const mobileURL = await site('../../fit-best-trainer/','/')
  browser = await chromium.launch({channel:process.env.FITBEST_MEMBERSHIP_BROWSER_CHANNEL || undefined})
  const office = await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:1000}})
  const mobile = await browser.newPage({locale:'zh-CN',viewport:{width:390,height:844},isMobile:true})
  for (const page of [office,mobile]) {
    page.setDefaultTimeout(20000)
    page.on('pageerror',err => logs.push(err.message))
    page.on('response',r => { if (r.status()>=400 && r.url().includes('/api/')) logs.push(r.status()+' '+new URL(r.url()).pathname) })
  }
  await office.addInitScript(({adminToken,actor,org}) => {
    localStorage.setItem('fitbest_admin_token',adminToken)
    localStorage.setItem('fitbest_admin_info',JSON.stringify({id:actor,name:'联验主管',role:'org_admin',orgId:org}))
  },fixture)
  await mobile.addInitScript(token => {
    localStorage.setItem('fitbest:access',token)
    localStorage.setItem('fitbest:lang','zh-CN')
  },fixture.memberToken)
  await office.goto(officeURL+'membership')
  await expect(office.getByRole('button',{name:'发卡',exact:true})).toBeVisible({timeout:45000})
  const dialog = office.getByRole('dialog')
  if (phase === 'issue') {
    await office.getByRole('menuitem',{name:'会员卡产品'}).click()
    await office.getByRole('button',{name:'新建卡产品'}).click()
    await dialog.getByLabel('产品名称').fill(product)
    await dialog.getByLabel('售价（元）').fill('60')
    await dialog.getByLabel('有效月数（可选）').fill('1')
    await dialog.getByLabel('所含权益').click()
    await office.locator('.ant-select-dropdown:visible').getByText('次卡',{exact:true}).click()
    await dialog.getByLabel('产品名称').click()
    await dialog.getByLabel('次卡初始次数').fill('3')
    await dialog.getByRole('button',{name:'确认提交'}).click()
    await expect(dialog).not.toBeVisible()
    await expect(office.getByRole('row').filter({hasText:product})).toBeVisible()
    await office.getByRole('menuitem',{name:'会员卡台账',exact:true}).click()
    await office.getByRole('button',{name:'发卡',exact:true}).click()
    await dialog.getByRole('combobox',{name:'选择会员'}).click()
    await office.locator('.ant-select-dropdown:visible').getByText(/预约会员/).first().click()
    await dialog.getByLabel('卡产品').click()
    await office.locator('.ant-select-dropdown:visible').getByText(new RegExp(product)).first().click()
    await dialog.getByRole('button',{name:'确认提交'}).click()
    await expect(dialog).not.toBeVisible()
    await expect(office.getByRole('row').filter({hasText:product})).toContainText('预约会员')
    await shot(office,'01-issued-card')
    await mobile.goto(mobileURL+'#/profile/membership')
    await expect(mobile.getByRole('heading',{name:product})).toBeVisible({timeout:45000})
    await expect(mobile.locator('article')).toContainText(/可用\s*3\s*次/)
    await mobile.goto(mobileURL+'#/profile/store-reservations?gym='+fixture.gym)
    await mobile.getByRole('button',{name:/18:00.*19:00.*名额/}).first().click()
    const slot = mobile.getByRole('dialog',{name:'预约详情'})
    await expect(slot.getByRole('combobox')).toContainText(product+' · 本次 1 次')
    await shot(mobile,'02-choose-card')
    await slot.getByRole('button',{name:'确认预约'}).click()
    await mobile.getByRole('dialog',{name:'确认提交这次预约？'}).getByRole('button',{name:'确认预约'}).click()
    await expect(mobile.getByRole('heading',{name:'预约成功'})).toBeVisible()
    await mobile.getByRole('button',{name:'完成',exact:true}).click()
    await mobile.goto(mobileURL+'#/profile/membership')
    await expect(mobile.locator('article')).toContainText(/已预占\s*1\s*次/)
  } else {
    await office.getByRole('menuitem',{name:'消费与充值流水'}).click()
    const charge = office.getByRole('row').filter({hasText:'预约入场'}).filter({hasText:product})
    await expect(charge).toHaveCount(1)
    await expect(charge).toContainText('-1')
    await shot(office,'03-admission-ledger')
    await mobile.goto(mobileURL+'#/profile/membership')
    await expect(mobile.locator('article')).toContainText(/可用\s*2\s*次/,{timeout:45000})
    await mobile.getByRole('button',{name:'查看此卡明细'}).click()
    await expect(mobile.locator('article').filter({hasText:'扣除'})).toHaveCount(1)
    await expect(mobile.locator('article').filter({hasText:'扣除'})).toContainText(/变动后剩余\s*2\s*次/)
    await mobile.goto(mobileURL+'#/profile/messages')
    const message = mobile.getByRole('link',{name:/预约入场扣费/})
    await expect(message).toHaveCount(1)
    await message.click()
    await expect(mobile.locator('article')).toContainText(/剩余\s*2(?:\.00)?\s*次/)
    await shot(mobile,'04-receipt')
    await mobile.getByRole('link',{name:'查看预约'}).click()
    await expect(mobile.locator('article').filter({hasText:product})).toContainText('已结算')
  }
  console.log('Membership browser '+phase+': passed')
} catch (error) {
  console.error('Browser diagnostics:',logs)
  for (const ctx of browser?.contexts() ?? []) for (const page of ctx.pages()) {
    console.error(page.url(),(await page.locator('body').innerText().catch(()=> '')).slice(-2000))
  }
  throw error
} finally {
  await browser?.close()
  await Promise.all(servers.map(s=>s.close()))
}
