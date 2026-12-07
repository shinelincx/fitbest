export type BrandFilter = 'all' | 'hyrox' | 'btwe'

export const brandOptions: { value: BrandFilter; label: string }[] = [
  { value: 'all', label: '全部品牌' },
  { value: 'hyrox', label: 'HYROX' },
  { value: 'btwe', label: 'BTWE' },
]

export function readBrandFilter(value: string | null): BrandFilter {
  return value === 'hyrox' || value === 'btwe' ? value : 'all'
}
