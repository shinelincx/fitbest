import zh from '../src/openfit/upstream/frontend/src/locales/zh.js'
import type { Exercise } from './planModel'

const chinese: Readonly<Record<string, string>> = zh

export function exerciseCaption(item: Exercise, language: string, layout: 'list' | 'detail' = 'list') {
  const fields = layout === 'list' ? [item.bp, item.tg, item.eq] : [item.bp, item.eq, item.tg]
  const tags = fields.filter((tag): tag is string => !!tag && typeof tag === 'string')
  if (item.custom || !language.startsWith('zh')) return tags.join(' · ')
  return tags.map(tag => {
    const key = tag.trim().toLowerCase()
    return Object.hasOwn(chinese, key) ? chinese[key] : tag
  }).join(' · ')
}
