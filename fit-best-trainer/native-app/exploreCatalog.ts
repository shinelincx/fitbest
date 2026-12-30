import { courseUnit, courseValue } from './measurement'
import { readImperial } from './workoutPreferences'
import { useCallback, useEffect, useState } from 'react'
import { apiBase, fetchApi } from '../src/api/clientPlatform'
import type { MachineType } from '../src/types'
import { parseCourse, type Course } from './course'
import { isSportMachine } from './showMachines'

export type CatalogKind = ExploreKind | Course['kind']
export type ExploreKind = 'VOD' | 'SCENIC'
export type Segment = {
  title: string
  seconds: number
  speedKph?: number | null
  inclinePercent?: number | null
  targets?: Record<string, number> | null
}
export type CatalogEntry = {
  id: string
  kind: ExploreKind | 'PROGRAM'
  title: string
  description?: string | null
  coach?: string | null
  tags: string[]
  durationSeconds?: number | null
  imageUrl?: string
  videoUrl?: string
  segments: Segment[]
}

export type ExploreVideo = CatalogEntry & { kind: ExploreKind }
export const levels = ['初级', '中级', '高级'] as const
export const landscapes = ['海滨', '城市', '森林', '山脉', '景区'] as const

// The server returns /api/v1/... paths. Keep the native gateway prefix, including /fit-best.
function mediaPath(id: string, asset: 'image' | 'video', path?: string | null) {
  const expected = `/equipment-content/${encodeURIComponent(id)}/${asset}`
  return path === '/api/v1' + expected || path === apiBase + expected ? apiBase + expected : undefined
}

function parseEntry(item: CatalogEntry): CatalogEntry {
  const segments = item.segments ?? []
  if (!item.id || typeof item.title !== 'string' || !item.title.trim() || !Array.isArray(segments)
    || segments.some(segment => !segment || typeof segment.title !== 'string' || !Number.isInteger(segment.seconds) || segment.seconds <= 0)
    || (item.kind === 'PROGRAM' && !segments.length)) throw Error('内容格式有误')
  return {
    ...item,
    title: item.title.trim(),
    tags: Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === 'string') : [],
    imageUrl: mediaPath(item.id, 'image', item.imageUrl),
    videoUrl: mediaPath(item.id, 'video', item.videoUrl),
    segments,
  }
}

async function fetchCatalog(machine: MachineType, controller: AbortController) {
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await fetchApi(`${apiBase}/equipment-content?machineType=${encodeURIComponent(machine)}`, {
      method: 'GET', signal: controller.signal, cache: 'no-store',
    })
    if (!response.ok) throw Error('内容加载失败')
    const raw = await response.json()
    if (!Array.isArray(raw)) throw Error('内容格式有误')
    return raw.filter(item => item && (!item.machineType || item.machineType === machine))
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchExploreCatalog(machine: MachineType, controller: AbortController): Promise<CatalogEntry[]> {
  const raw = await fetchCatalog(machine, controller)
  return raw.filter(item => ['VOD', 'SCENIC', 'PROGRAM'].includes(item.kind)).map(parseEntry)
}

export async function fetchTrainingCatalog(machine: MachineType, controller: AbortController) {
  const raw = isSportMachine(machine) ? await fetchCatalog(machine, controller) : []
  const videos = raw.filter(item => item.kind === 'VOD' || item.kind === 'SCENIC').map(parseEntry) as ExploreVideo[]
  return { videos, courses: raw.flatMap(parseCourse) }
}

export async function fetchExploreVideos(machine: MachineType, controller: AbortController): Promise<ExploreVideo[]> {
  return (await fetchTrainingCatalog(machine, controller)).videos
}

export function useExploreCatalog(machine: MachineType | undefined) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; data?: ExploreVideo[]; courses?: Course[]; error?: string }>()
  const key = machine && machine + ':' + attempt
  const refresh = useCallback(() => setAttempt(value => value + 1), [])

  useEffect(() => {
    if (!machine || !key) return
    let active = true
    const controller = new AbortController()
    void fetchTrainingCatalog(machine, controller).then(({ videos: data, courses }) => {
      if (active) setResult({ key, data, courses })
    }).catch(() => {
      if (active) setResult({ key, error: '内容加载失败，请重试。' })
    })
    return () => { active = false; controller.abort() }
  }, [machine, key])

  const current = result?.key === key ? result : undefined
  return { courses: current?.courses, data: current?.data, error: current?.error, loading: !!machine && !current, refresh }
}

export function catalogDuration({ durationSeconds, segments }: Pick<CatalogEntry, 'durationSeconds' | 'segments'>) {
  return durationSeconds && Number.isFinite(durationSeconds) && durationSeconds > 0
    ? durationSeconds
    : segments.reduce((sum, segment) => sum + segment.seconds, 0)
}

export function durationGroup(seconds: number) {
  return seconds <= 0 ? 0 : seconds <= 1800 ? 1 : seconds <= 2700 ? 2 : 3
}

export function segmentAt(segments: Segment[], elapsed: number) {
  let end = 0
  return segments.findIndex(segment => {
    end += segment.seconds
    return elapsed < end
  })
}

export function targetMetrics(machine: MachineType, segment: Segment, imperial = readImperial()) {
  const targets = segment.targets
  const fields = [
    ['速度', segment.speedKph == null ? null : courseValue('speed_kmh', segment.speedKph, imperial), courseUnit('speed_kmh', 'km/h', imperial)],
    ['坡度', segment.inclinePercent, '%'],
    ['踏频', targets?.cadenceRpm, 'rpm'],
    ['阻力档位', targets?.resistanceLevel, ''],
    ['功率', targets?.powerWatts, 'W'],
    ['步频', targets?.stepRateSpm, 'spm'],
    [machine === 'ski' ? '拉频' : '桨频', targets?.strokeRateSpm, 'spm'],
    ['配速', targets?.paceSecondsPer500m, 's/500m'],
  ] as const
  return fields.flatMap(([label, value, unit]) => typeof value === 'number' && Number.isFinite(value) ? [{ label, value, unit }] : [])
}
