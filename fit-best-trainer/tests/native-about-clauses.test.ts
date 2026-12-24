import { afterEach, expect, it, vi } from 'vitest'
import { aboutCompany, aboutLanguage, clauseBlocks, fetchAboutClause } from '../native-app/aboutClauses'

afterEach(() => vi.unstubAllGlobals())

const clause = {
  brandid: 100, appid: 20, type: 1, content: '<span>用户协议</span><br/>正文',
  encontent: '<h1>User Agreement</h1><p>Terms</p>',
}

it('关于我们显示原版公司名称，非中文界面使用英文协议', () => {
  expect(aboutCompany('zh-CN')).toBe('乐身网络技术(厦门)有限公司')
  expect(aboutLanguage('zh-CN')).toBe(0)
  for (const lang of ['en', 'ja', 'ko', 'de', 'fr', 'es']) {
    expect(aboutLanguage(lang)).toBe(1)
    expect(aboutCompany(lang)).toBe('Leshen Network Technology (Xiamen) Co., Ltd.')
  }
})

it.each([
  ['用户协议', 1, 0, '正文'], ['用户协议', 1, 1, 'Terms'],
  ['隐私政策', 2, 0, '隐私正文'], ['隐私政策', 2, 1, 'Privacy'],
] as const)('读取 %s 原文，类型 %i，语言 %i', async (title, type, langId, expected) => {
  const document = type === 1 ? clause : { ...clause, type, content: '隐私正文', encontent: 'Privacy' }
  const request = vi.fn().mockResolvedValue(Response.json({ res: 'success', clause: document }))
  vi.stubGlobal('fetch', request)
  const { signal } = new AbortController()
  const blocks = await fetchAboutClause(title, langId, signal)
  const [url, init] = request.mock.calls[0]
  expect(url).toBe('https://www.thinkfiter.com/aifitbest.php/login/getclause')
  expect(init).toMatchObject({ method: 'POST', credentials: 'omit', signal })
  expect(JSON.parse(init.body)).toEqual({ type, appid: 20, brandid: 100, langid: langId, langId })
  expect(blocks.at(-1)).toMatchObject({ text: expected })
})

it('只渲染协议正文和允许的 HTTPS 插图，保留段落和实体', () => {
  const path = 'fitbest.thinkfiter.com/public/neweditor/attached/image/20230428/test.png'
  const blocks = clauseBlocks('<h1>隐私政策</h1><p>甲&amp;乙<br>“&#x41;”&nbsp;条款</p>'
    + '<style>body{}</style><script>alert(1)</script><img src="https://invalid.test/a.png">'
    + '<img src="http://' + path + '"/><p>结束</p>')
  expect(blocks).toEqual([
    { text: '隐私政策', heading: true }, { text: '甲&乙', heading: false }, { text: '“A” 条款', heading: false },
    { image: 'https://' + path }, { text: '结束', heading: false },
  ])
})

it('不展示其他品牌、错误类型、缺少正文或请求失败的协议', async () => {
  for (const fields of [{ brandid: 1 }, { appid: 1 }, { type: 2 }, { content: '<p> </p>' }, { content: null }]) {
    vi.stubGlobal('fetch', async () => Response.json({ res: 'success', clause: { ...clause, ...fields } }))
    await expect(fetchAboutClause('用户协议', 0, new AbortController().signal)).rejects.toThrow()
  }
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }))
  await expect(fetchAboutClause('用户协议', 0, new AbortController().signal)).rejects.toThrow()
})
