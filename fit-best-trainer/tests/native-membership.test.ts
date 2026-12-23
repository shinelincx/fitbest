import { describe, expect, it } from 'vitest'
import { membershipEntry } from '../native-app/membershipEntry'

describe('会员卡明细展示', () => {
  it('期限卡发卡不显示后台占位的零余额，备注去掉重复动作', () => {
    const result = membershipEntry({ kind: 'issue_term', benefit_kind: 'term', details: '发卡： 年卡', delta: 0, remaining: 0 })
    expect(result).toEqual({ title: '发卡', note: '年卡', amount: undefined })
  })

  it('储值卡按服务端变动额和变动后余额展示，保留小数与单位', () => {
    const result = membershipEntry({ kind: 'issue_stored', benefit_kind: 'stored', details: '发卡:储值卡', delta: 20.5, remaining: 30.5 })
    expect(result.amount).toEqual({ delta: '+20.5', label: '变动后余额', balance: 30.5, unit: '元' })
    expect(result.note).toBe('储值卡')
  })

  it('次卡保留负向变动和实际为零的剩余次数', () => {
    const result = membershipEntry({ kind: 'admission', benefit_kind: 'visit', details: '预约入场', delta: -1, remaining: 0 })
    expect(result).toEqual({ title: '预约入场', note: '', amount: { delta: '-1', label: '变动后剩余', balance: 0, unit: '次' } })
  })

  it('未知账务类型保留说明，不泄漏枚举或编造计量单位', () => {
    const result = membershipEntry({ kind: 'other_change', benefit_kind: null, details: '门店调整', delta: 0, remaining: 0 })
    expect(result).toEqual({ title: '会员卡变动', note: '门店调整', amount: undefined })
  })
})
