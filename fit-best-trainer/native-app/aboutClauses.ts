// NewAiFitbest pages/about/about.vue — public documents, independent of the signed-in account.
const endpoint = 'https://www.thinkfiter.com/aifitbest.php/login/getclause'
const types = { 用户协议: 1, 隐私政策: 2 } as const
export type ClauseTitle = keyof typeof types
export type ClauseBlock = { text: string; heading: boolean } | { image: string }

export function aboutLanguage(language: string) {
  return /^zh\b/i.test(language) ? 0 : 1
}

export function aboutCompany(language: string) {
  return aboutLanguage(language) === 0 ? '乐身网络技术(厦门)有限公司' : 'Leshen Network Technology (Xiamen) Co., Ltd.'
}

const entities: Record<string, string> = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', emsp: '　', ensp: ' ',
}

function decodeText(text: string) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (raw, name: string) => {
    if (!name.startsWith('#')) return Object.hasOwn(entities, name) ? entities[name] : raw
    const code = Number(name.slice(1).replace(/^x/i, '0x'))
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : raw
  })
}

// Render only native text and the publisher's inline illustrations. Never run remote HTML.
export function clauseBlocks(html: string) {
  const blocks: ClauseBlock[] = []
  const source = html.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/\s+/g, ' ')
  for (const part of source.split(/(<img\b[^>]*>)/gi)) {
    if (/^<img\b/i.test(part)) {
      const uri = part.match(/\bsrc\s*=\s*["'](https?:\/\/fitbest\.thinkfiter\.com\/public\/neweditor\/attached\/image\/[^"']+)["']/i)?.[1]
      if (uri) blocks.push({ image: decodeText(uri).replace(/^http:/i, 'https:') })
      continue
    }
    const lines = part.replace(/<(?:br|\/?p|\/?div|\/?h[1-6]|\/li)\b[^>]*>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '\n• ').replace(/<\/?[a-z][^>]*>/gi, '').split('\n')
    for (const line of lines) {
      const text = decodeText(line).trim()
      if (text) blocks.push({ text, heading: !blocks.length || /^(?:【[^】]+】$|\d+\.\s+[A-Z][^.!?]{1,75}$)/.test(text) })
    }
  }
  return blocks
}

export async function fetchAboutClause(title: ClauseTitle, langId: 0 | 1, signal: AbortSignal) {
  const params = { type: types[title], brandid: 100, appid: 20, langid: langId, langId }
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params), credentials: 'omit', signal,
  })
  if (!response.ok) throw new Error('Clause request failed')
  const result = await response.json()
  const clause = result?.clause
  const html = langId === 0 ? clause?.content : clause?.encontent
  if (result?.res !== 'success' || clause?.type !== params.type || clause.brandid !== params.brandid
    || clause.appid !== params.appid || typeof html !== 'string') throw new Error('Invalid clause')
  const blocks = clauseBlocks(html)
  if (!blocks.some(block => 'text' in block)) throw new Error('Missing clause text')
  return blocks
}
