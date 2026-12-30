import { metresPerMile } from './measurement'
import { EXTERNAL_APPS } from '../src/mock/data'

// These are previews of the standard courses. Timing and plan selection stay in each trainer.
const courses = {
  hyrox: {
    color: '#e03e34',
    section: '赛事训练',
    tag: '模拟赛计时',
    summary: '8 组 · {{distance}} 跑步 · 8 个功能站',
    runMeters: 1000,
    stations: [
      ['滑雪机'], ['推雪橇'], ['拉雪橇'], ['波比跳远'],
      ['划船机'], ['农夫行走'], ['沙袋箭步走'], ['药球过墙'],
    ],
  },
  btwe: {
    color: '#60a92c',
    section: '专项训练',
    tag: 'AI 教练',
    summary: '4 个模块 · {{distance}} 跑步 · 8 项训练',
    runMeters: 800,
    stations: [
      ['划船机', '推雪橇'], ['滑雪机', '拉雪橇'],
      ['风阻单车', '波比跳远'], ['划船机', '沙袋弓箭步'],
    ],
  },
}

export const challenges = EXTERNAL_APPS.flatMap(app => {
  const { id } = app
  if (id !== 'hyrox' && id !== 'btwe') return []
  return [{ ...app, ...courses[id] }]
})
export type Challenge = typeof challenges[number]

export function challengeUrl(origin: string, challenge: Challenge, page: 'home' | 'records') {
  return origin + challenge.href + (page === 'records' ? '#/records' : '')
}

export function challengeDistances(app: Challenge, imperial: boolean) {
  const total = app.runMeters * app.stations.length
  const miles = (m: number) => (m / metresPerMile).toFixed(2) + ' mi'
  return {
    distance: imperial ? miles(total) : total / 1000 + ' km',
    perRound: imperial ? miles(app.runMeters) : app.runMeters + ' m',
  }
}
