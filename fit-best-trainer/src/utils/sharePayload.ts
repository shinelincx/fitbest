import i18n from '../i18n'
import type { MachineSession, StrengthSession } from '../types'
import { formatTime } from './format'
import { startOfWeek, trainingStreak } from './stats'
import { fromByteArray, toByteArray } from 'base64-js'

export type ShareStat = { label: string; value: string }

export type ShareData = {
  v: 1
  id: string
  machine: string
  subtitle: string
  date: string
  metricLabel: string
  metricValue: string
  metricUnit: string
  stats: ShareStat[]
  nickname?: string
  avatar?: string
}

export type StrengthShareData = {
  v: 3
  id: string
  exercise: string
  subtitle: string
  date: string
  metricLabel: string
  metricValue: string
  metricUnit: string
  stats: ShareStat[]
  sets: { weight: number; reps: number; romCm?: number }[]
  nickname?: string
  avatar?: string
}

export type WeeklyData = {
  v: 2
  id: string
  range: string
  count: number
  durationSec: number
  distanceM: number
  calories: number
  streak: number
  days: number[]
  nickname?: string
  avatar?: string
}

export type SharePayload = ShareData | WeeklyData | StrengthShareData

type BuildOptions = {
  machineName: string
  subtitle: string
  nickname?: string
  avatar?: string
  showHeartRate: boolean
}

export function buildShareData(session: MachineSession, opts: BuildOptions): ShareData {
  const isDistance = session.mode === 'distance'
  const stats: ShareStat[] = [
    isDistance
      ? { label: i18n.t('总用时'), value: formatTime(session.durationSec) }
      : { label: i18n.t('距离'), value: `${(session.distanceM / 1000).toFixed(2)} km` },
    { label: i18n.t('消耗'), value: `${session.calories} kcal` },
    opts.showHeartRate && session.avgHr
      ? { label: i18n.t('平均心率'), value: `${session.avgHr} bpm` }
      : session.avgSpeed
        ? { label: i18n.t('平均速度'), value: `${Number(session.avgSpeed.toFixed(2))} km/h` }
        : { label: i18n.t('步频 / 桨频'), value: `${session.cadence}` },
  ]

  return {
    v: 1,
    id: session.id,
    machine: opts.machineName,
    subtitle: opts.subtitle,
    date: new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(
      new Date(session.date),
    ),
    metricLabel: isDistance ? i18n.t('距离') : i18n.t('总用时'),
    metricValue: isDistance ? (session.distanceM / 1000).toFixed(2) : formatTime(session.durationSec),
    metricUnit: isDistance ? i18n.t('公里') : i18n.t('时:分:秒'),
    stats,
    nickname: opts.nickname?.trim() || undefined,
    avatar: opts.nickname ? opts.avatar : undefined,
  }
}

type StrengthBuildOptions = {
  subtitle: string
  nickname?: string
  avatar?: string
}

export function buildStrengthShareData(
  session: StrengthSession,
  opts: StrengthBuildOptions,
): StrengthShareData {
  const best = session.bestSet
  const sets = session.sets.map((s) => ({
    weight: s.weight,
    reps: s.reps,
    romCm: s.romCm,
  }))
  const stats: ShareStat[] = [
    { label: i18n.t('总次数'), value: `${session.totalReps}` },
    best
      ? {
          label: i18n.t('最佳 {{weight}}kg × {{reps}}', { weight: best.weight, reps: best.reps }),
          value: `${best.weight} × ${best.reps}`,
        }
      : { label: i18n.t('组数'), value: `${session.sets.length}` },
    session.e1rm > 0
      ? { label: i18n.t('预估 1RM'), value: `${Math.round(session.e1rm)} kg` }
      : { label: i18n.t('总用时'), value: formatTime(session.durationSec) },
  ]
  const volumeStr =
    session.volumeKg >= 1000 ? (session.volumeKg / 1000).toFixed(2) : `${Math.round(session.volumeKg)}`

  return {
    v: 3,
    id: session.id,
    exercise: session.exerciseName,
    subtitle: opts.subtitle,
    date: new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(
      new Date(session.date),
    ),
    metricLabel: i18n.t('训练容量'),
    metricValue: volumeStr,
    metricUnit: session.volumeKg >= 1000 ? i18n.t('吨') : 'kg',
    stats,
    sets,
    nickname: opts.nickname?.trim() || undefined,
    avatar: opts.nickname ? opts.avatar : undefined,
  }
}

export function buildWeeklyData(
  sessions: MachineSession[],
  opts: { nickname?: string; avatar?: string },
): WeeklyData {
  const start = startOfWeek()
  const end = new Date(start)
  end.setDate(start.getDate() + 6)
  const week = sessions.filter((s) => {
    const t = new Date(s.date).getTime()
    return t >= start.getTime() && t <= Date.now()
  })

  const days = Array(7).fill(0) as number[]
  week.forEach((s) => {
    const idx = (new Date(s.date).getDay() + 6) % 7
    days[idx] += Math.round(s.durationSec / 60)
  })

  return {
    v: 2,
    id: `w-${start.toISOString().slice(0, 10)}`,
    range: i18n.t('{{startMonth}}月{{startDay}}日 – {{endMonth}}月{{endDay}}日', {
      startMonth: start.getMonth() + 1,
      startDay: start.getDate(),
      endMonth: end.getMonth() + 1,
      endDay: end.getDate(),
    }),
    count: week.length,
    durationSec: week.reduce((a, s) => a + s.durationSec, 0),
    distanceM: week.reduce((a, s) => a + s.distanceM, 0),
    calories: week.reduce((a, s) => a + s.calories, 0),
    streak: trainingStreak(sessions),
    days,
    nickname: opts.nickname?.trim() || undefined,
    avatar: opts.nickname ? opts.avatar : undefined,
  }
}

export function encodeShare(data: SharePayload): string {
  const bytes = new TextEncoder().encode(JSON.stringify(data))
  return fromByteArray(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function shareFragment(data: SharePayload): string {
  return `#/s/${encodeURIComponent(data.id)}?d=${encodeShare(data)}`
}

function validNumber(value: number) {
  return Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER
}

// 公开链接可由任何人构造。只将符合既有三种成绩卡格式的内容交给渲染层。
function isValidShare(data: SharePayload) {
  if (!data || typeof data.id !== 'string' || !data.id.trim()
    || (data.nickname !== undefined && typeof data.nickname !== 'string')
    || (data.avatar !== undefined && typeof data.avatar !== 'string')) return false
  if (data.v === 2) {
    return typeof data.range === 'string' && Array.isArray(data.days) && data.days.length === 7
      && data.days.every(validNumber)
      && [data.count, data.durationSec, data.distanceM, data.calories, data.streak].every(validNumber)
  }
  if (data.v !== 1 && data.v !== 3) return false
  if (!data.metricValue || ![data.date, data.subtitle, data.metricLabel, data.metricValue, data.metricUnit]
    .every(value => typeof value === 'string')) return false
  if (!Array.isArray(data.stats) || !data.stats.every(item =>
    typeof item?.label === 'string' && typeof item.value === 'string')) return false
  return data.v === 1 ? typeof data.machine === 'string'
    : typeof data.exercise === 'string' && Array.isArray(data.sets) && data.sets.every(set =>
      validNumber(set?.weight) && validNumber(set.reps) && (set.romCm === undefined || validNumber(set.romCm)))
}

export function decodeShare(token: string | null): SharePayload | null {
  if (!token || token.length > 1_048_576 || token.length % 4 === 1 || !/^[\w-]+$/.test(token)) return null
  try {
    const base64 = token.replace(/-/g, '+').replace(/_/g, '/')
    const bytes = toByteArray(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as SharePayload
    return isValidShare(parsed) ? parsed : null
  } catch {
    return null
  }
}
