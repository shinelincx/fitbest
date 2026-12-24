import { describe, expect, it } from 'vitest'
import { dialArc, dialPoint, extraReadings, lapMeters, lapProgress, trackPoint } from '../native-app/workoutTrack'

describe('training track', () => {
  it('uses metres and wraps at the start line without resetting the device distance', () => {
    expect(lapProgress(0)).toEqual({ laps: 0, fraction: 0 })
    expect(lapProgress(500)).toEqual({ laps: 1, fraction: .25 })
    expect(lapProgress(1200)).toEqual({ laps: 3, fraction: 0 })
    for (const missing of [undefined, NaN, -1, Infinity]) expect(lapProgress(missing)).toBeUndefined()
  })

  it('uses the selected sport’s visual lap scale with no change to telemetry', () => {
    expect(lapMeters('treadmill')).toBe(400)
    expect(lapProgress(1250, 'rower')).toEqual({ laps: 2, fraction: .5 })
    expect(lapProgress(1250, 'spin')).toEqual({ laps: 1, fraction: .25 })
    expect(lapProgress(1000, 'bike')).toEqual({ laps: 1, fraction: 0 })
    expect(lapMeters('upright')).toBe(1000)
    expect(lapMeters('ski')).toBe(500)
  })

  it('starts at the chequered line and follows the oval clockwise', () => {
    const arc = Math.PI * 57
    const length = 460 + 2 * arc
    const points = [[0, 89, 7], [205, 294, 7], [205 + arc / 2, 351, 64],
      [length / 2, 269, 121], [435 + arc * 1.5, 7, 64], [length, 89, 7]]
    points.forEach(([distance, x, y]) => {
      const p = trackPoint(distance / length)
      expect(p.x).toBeCloseTo(x)
      expect(p.y).toBeCloseTo(y)
      expect(p.position).toBeCloseTo(distance)
    })
  })

  it('sweeps 270 degrees on the goal dial and clamps at the finish', () => {
    expect(dialPoint(.5).x).toBeCloseTo(100)
    expect(dialPoint(.5).y).toBeCloseTo(6)
    expect(dialPoint(0).x).toBeLessThan(100)
    expect(dialPoint(1).x).toBeGreaterThan(100)
    expect(dialArc(0)).toBeUndefined()
    expect(dialArc(NaN)).toBeUndefined()
    expect(dialArc(50)).toContain('A88 88 0 0 1')
    expect(dialArc(90)).toContain('A88 88 0 1 1')
    expect(dialArc(120)).toBe(dialArc(100))
  })

  it('keeps zero readings, uses the machine cadence unit and skips absent measurements', () => {
    expect(extraReadings('rower', { cadence: 18, strokeCount: 0, power: NaN })).toEqual([
      { label: '桨频', value: 18, unit: 'spm' }, { label: '划次', value: 0, unit: '' },
    ])
    expect(extraReadings('spin', { cadence: 63 })[0]).toEqual({ label: '踏频', value: 63, unit: 'rpm' })
    expect(extraReadings('stair', { floors: 4, elevationGain: 12 }).map(r => r.label)).toEqual(['楼层', '爬升'])
    expect(extraReadings('treadmill', {})).toEqual([])
  })

  it('distinguishes steps on the console from strides and rowing strokes', () => {
    expect(extraReadings('treadmill', { strokeCount: 0 })).toEqual([{ label: '步数', value: 0, unit: '' }])
    expect(extraReadings('stair', { strideCount: 33 })).toEqual([{ label: '步数', value: 33, unit: '' }])
    expect(extraReadings('stair', { strokeCount: 20, strideCount: 33 })).toEqual([{ label: '步数', value: 20, unit: '' }])
    expect(extraReadings('elliptical', { strideCount: 50.5 })).toEqual([{ label: '累计步幅', value: 50.5, unit: '' }])
    expect(extraReadings('ski', { strokeCount: 30 })).toEqual([{ label: '划次', value: 30, unit: '' }])
  })
})
