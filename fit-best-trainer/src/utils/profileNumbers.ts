import type { Account } from './auth'

export const bodyNumbers = [
  { id: 'heightCm', label: '身高（cm）', min: 50, max: 250, step: 0.1, example: 175.5 },
  { id: 'weightKg', label: '体重（kg）', min: 20, max: 300, step: 0.1, example: 68.5 },
] as const
export const habitNumbers = [
  { id: 'habitSessions', label: '每周运动次数', min: 0, max: 100, step: 1, example: 3 },
  { id: 'habitMinutes', label: '每次运动时长（分钟）', min: 0, max: 1440, step: 1, example: 30 },
] as const
export const profileNumbers = [...bodyNumbers, ...habitNumbers]

export function numberDraft(user: Account) {
  return Object.fromEntries(profileNumbers.map(({ id }) => [id, String(user[id] ?? '')]))
}
