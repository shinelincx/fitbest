import { afterEach, expect, it, vi } from 'vitest'
import { apiBase, fetchApi } from '../src/api/clientPlatform'
import { catalogDuration, durationGroup, fetchExploreCatalog, segmentAt, targetMetrics } from '../native-app/exploreCatalog'

vi.mock('../src/api/clientPlatform', () => ({
  apiBase: 'https://example.test/fit-best/api/v1',
  fetchApi: vi.fn(),
}))

const transport = vi.mocked(fetchApi)
const entry = {
  id: 'a1', kind: 'VOD', title: ' 跑步入门 ', imageUrl: '/api/v1/equipment-content/a1/image',
  videoUrl: '/api/v1/equipment-content/a1/video', durationSeconds: 120,
}
const segments = [
  { title: '热身', seconds: 30, speedKph: 3.5, inclinePercent: 0 },
  { title: '匀速', seconds: 60, speedKph: 6, inclinePercent: 2 },
]

afterEach(() => { transport.mockReset(); vi.useRealTimers() })

it('详情和筛选共用发布时长，缺少时长时按真实分段求和', () => {
  expect(catalogDuration({ durationSeconds: 120, segments })).toBe(120)
  expect(catalogDuration({ durationSeconds: null, segments })).toBe(90)
  expect(catalogDuration({ segments: [] })).toBe(0)
})

it('时长筛选在 30 和 45 分钟边界只命中一档，未知时长不匹配限时条件', () => {
  expect([0, 1, 1800, 1801, 2700, 2701].map(durationGroup)).toEqual([0, 1, 1, 2, 2, 3])
})

it('使用公开目录和原生网关前缀，保留已发布顺序，过滤已归档课程', async () => {
  transport.mockResolvedValue(Response.json([
    { ...entry, kind: 'SCENIC' }, { ...entry, kind: 'COURSE' }, entry,
    { id: 'a2', title: '分段程序', kind: 'PROGRAM', segments, durationSeconds: 90 },
  ]))
  const controller = new AbortController()
  const data = await fetchExploreCatalog('treadmill', controller)
  expect(transport).toHaveBeenCalledWith(apiBase + '/equipment-content?machineType=treadmill', {
    method: 'GET', signal: controller.signal, cache: 'no-store',
  })
  expect(data.map(item => item.kind)).toEqual(['SCENIC', 'VOD', 'PROGRAM'])
  expect(data[1]).toMatchObject({
    imageUrl: apiBase + '/equipment-content/a1/image', videoUrl: apiBase + '/equipment-content/a1/video',
    title: '跑步入门', tags: [], segments: [],
  })
  expect(data[2].segments).toEqual(segments)
  expect(data[2].videoUrl).toBeUndefined()
})

it('空目录与网络失败、训练程序缺少有效分段分开处理', async () => {
  transport.mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json([{ ...entry, kind: 'PROGRAM', segments: [] }]))
    .mockResolvedValueOnce(Response.json([{ ...entry, segments: [{ title: '无效', seconds: 0 }] }]))
  const load = () => fetchExploreCatalog('spin', new AbortController())
  await expect(load()).resolves.toEqual([])
  await expect(load()).rejects.toThrow('内容加载失败')
  await expect(load()).rejects.toThrow('内容格式有误')
  await expect(load()).rejects.toThrow('内容格式有误')
})

it('只使用与当前条目对应的媒体路径', async () => {
  transport.mockResolvedValue(Response.json([{ ...entry,
    videoUrl: 'https://other.test/movie.mp4', imageUrl: '/api/v1/equipment-content/other/image' }]))
  const [item] = await fetchExploreCatalog('bike', new AbortController())
  expect(item.imageUrl).toBeUndefined()
  expect(item.videoUrl).toBeUndefined()
})

it('目录请求超时后中止，不把失败当成零条内容', async () => {
  vi.useFakeTimers()
  transport.mockImplementation((_url, opts) => new Promise((_resolve, reject) => {
    opts.signal?.addEventListener('abort', () => reject(Error('aborted')))
  }))
  const controller = new AbortController()
  const failed = expect(fetchExploreCatalog('rower', controller)).rejects.toThrow('aborted')
  await vi.advanceTimersByTimeAsync(12000)
  await failed
  expect(controller.signal.aborted).toBe(true)
})

it('分段边界立即切换，超出编排时长不继续展示上一段目标', () => {
  expect(segmentAt(segments, 0)).toBe(0)
  expect(segmentAt(segments, 29.9)).toBe(0)
  expect(segmentAt(segments, 30)).toBe(1)
  expect(segmentAt(segments, 90)).toBe(-1)
  expect(segmentAt([], 10)).toBe(-1)
})

it('显示真实零坡度、踏频和功率，区分滑雪机和划船机的训练目标', () => {
  expect(targetMetrics('treadmill', segments[0])).toEqual([
    { label: '速度', value: 3.5, unit: 'km/h' }, { label: '坡度', value: 0, unit: '%' },
  ])
  const ride = { title: '骑行', seconds: 60, targets: { cadenceRpm: 45, powerWatts: 80 } }
  expect(targetMetrics('bike', ride).map(value => value.value)).toEqual([45, 80])
  const pull = { title: '拉动', seconds: 30, targets: { strokeRateSpm: 24, paceSecondsPer500m: 100 } }
  expect(targetMetrics('ski', pull)[0].label).toBe('拉频')
  expect(targetMetrics('rower', pull)[0].label).toBe('桨频')
})
