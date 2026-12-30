import { expect, it } from 'vitest'
import { EXTERNAL_APPS } from '../src/mock/data'
import { challengeDistances, challenges, challengeUrl } from '../native-app/challengeCatalog'
import { EXERCISES as hyroxExercises, HYROX_MODULES } from '../../hyrox-trainer/src/mock/data'
import { EXERCISES as btweExercises, BTWE_MODULES } from '../../btwe-trainer/src/mock/data'

it('赛事入口使用当前站点的训练端和对应 HD 页面', () => {
  expect(EXTERNAL_APPS.map(({ href }) => href)).toEqual(['/hyrox/', '/btwe/'])
  for (const { href } of EXTERNAL_APPS) {
    expect(new URL(href, 'https://cloud.thinkfiter.com/fitbest/').origin).toBe('https://cloud.thinkfiter.com')
    expect(new URL(`${href}HD/`, 'https://cloud.thinkfiter.com/fitbest/').pathname).toBe(`${href}HD/`)
  }
})

it('原生挑战按 HYROX、BTWE 展示，训练和记录各自进入对应站点', () => {
  const origin = 'https://cloud.thinkfiter.com'
  expect(challenges.map(({ name }) => name)).toEqual(['HYROX', 'BTWE'])
  for (const app of challenges) {
    const base = origin + '/' + app.name.toLowerCase() + '/'
    expect(challengeUrl(origin, app, 'home')).toBe(base)
    expect(challengeUrl(origin, app, 'records')).toBe(base + '#/records')
  }
})

it('挑战详情的跑步距离、动作及顺序与两个训练端的标准赛制一致', () => {
  const [hyrox, btwe] = challenges
  const course = (app: typeof hyrox) => app.stations.map(items => [app.runMeters, ...items])
  expect(course(hyrox)).toEqual(HYROX_MODULES.map(group => [
    group.runDistance,
    hyroxExercises.find(item => item.id === group.stationExerciseId)?.name.split(' ')[0],
  ]))
  expect(course(btwe)).toEqual(BTWE_MODULES.map(group => [
    group.runDistance,
    btweExercises.find(item => item.id === group.cardioExerciseId)?.name,
    btweExercises.find(item => item.id === group.strengthExerciseId)?.name,
  ]))
})

it('挑战卡片、详细赛程和分段都按当前单位显示，原始距离保持为米', () => {
  const race = challenges.find(c => c.id === 'hyrox')!
  const coach = challenges.find(c => c.id === 'btwe')!
  expect(challengeDistances(race, true)).toEqual({ distance: '4.97 mi', perRound: '0.62 mi' })
  expect(challengeDistances(coach, true)).toEqual({ distance: '1.99 mi', perRound: '0.50 mi' })
  expect(challengeDistances(coach, false)).toEqual({ distance: '3.2 km', perRound: '800 m' })
  expect(challengeDistances(race, false)).toEqual({ distance: '8 km', perRound: '1000 m' })
})
