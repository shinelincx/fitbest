import { expect, it } from 'vitest'
import { identityChange, profileAge } from '../native-app/profileFields'
import type { Account } from '../src/utils/auth'

const today = new Date(2026, 5, 15)
const account: Account = { id: 'member', nickname: '测试', phone: '', passwordHash: '', createdAt: '2026-01-01' }

it.each([
  ['2000-06-14', 26, '1996-06-14'],
  ['2000-06-15', 26, '1996-06-15'],
  ['2000-06-16', 25, '1995-06-16'],
] as const)('按完整生日 %s 算周岁，修改年龄时只更新生日年份', (birthDate, age, expected) => {
  const user = { ...account, birthDate, birthYear: 2000 }
  expect(profileAge(user, today)).toBe(age)
  expect(identityChange(user, 'age', String(age), today).patch).toBeUndefined()
  const change = identityChange(user, 'age', '30', today)
  expect(change.patch).toStrictEqual({ birthDate: expected })
  expect(profileAge({ ...user, ...change.patch }, today)).toBe(30)
})

it('缺少出生信息时年龄留空，只知道出生年份时按年估算', () => {
  expect(profileAge(account, today)).toBeUndefined()
  const user = { ...account, birthYear: 2000 }
  expect(profileAge(user, today)).toBe(26)
  expect(identityChange(user, 'age', '26', today).patch).toBeUndefined()
  expect(identityChange(user, 'age', '35', today).patch).toStrictEqual({ birthYear: 1991 })
})

it('首次设置年龄允许滚轮两端的值，不虚构出生月日', () => {
  expect(identityChange(account, 'age', '8', today).patch).toStrictEqual({ birthYear: 2018 })
  expect(identityChange(account, 'age', '80', today).patch).toStrictEqual({ birthYear: 1946 })
})

it.each(['7', '81', '20.5'])('不允许新填入无效年龄 %s', draft => {
  const change = identityChange(account, 'age', draft, today)
  expect(change.patch).toBeUndefined()
  expect(change.error).toBeTruthy()
})

it('原有生日算出的年龄超出滚轮范围时仍保留原资料', () => {
  const user = { ...account, birthDate: '1940-01-01', birthYear: 1940 }
  expect(profileAge(user, today)).toBe(86)
  expect(identityChange(user, 'age', '86', today).patch).toBeUndefined()
})

it('闰日生日改到非闰年时提示重新确认，允许用户显式指定正确生日', () => {
  const user = { ...account, birthDate: '2000-02-29', birthYear: 2000 }
  const invalid = identityChange(user, 'age', '25', today)
  expect(invalid.error).toBeTruthy()
  expect(invalid.patch).toBeUndefined()
  expect(identityChange(user, 'birthDate', '2001-02-28', today).patch).toStrictEqual({ birthDate: '2001-02-28' })
  expect(identityChange(user, 'age', '30', today).patch).toStrictEqual({ birthDate: '1996-02-29' })
})
