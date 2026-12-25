import { describe, expect, it, vi } from 'vitest'
import { emptySamples, finishCardioWorkout, machineSteps, sampleCardio } from '../src/utils/cardioWorkout'
import { calorieProgress } from '../native-app/goalTarget'
import { nativeCardioMinimum } from '../src/utils/trainingGoals'

function workout() {
  return {
    workout: { id: 'run-1', deviceId: 'belt-a', startedAt: '2026-12-24T07:00:00Z' },
    machine: 'treadmill' as const, mode: 'free' as const, target: 0, rounds: 8, reached: false,
    metrics: { distance: 101.6, calories: 7.6 }, elapsed: 37, samples: emptySamples(),
    device: { connected: true, deviceId: 'belt-a' }, stopDevice: vi.fn(async () => {}),
  }
}

describe('shared FitBest workout records', () => {
  it.each(['rower', 'ski', 'stair'] as const)('原生 %s 仅在没有距离时采用计次，仍要求满 20 秒', async machine => {
    const data = { ...workout(), machine, minimum: nativeCardioMinimum, metrics: { strokeCount: 10 } }
    expect((await finishCardioWorkout({ ...data, elapsed: 19 })).record).toBeUndefined()
    expect((await finishCardioWorkout({ ...data, elapsed: 20 })).record).toMatchObject({ durationSec: 20 })
    expect((await finishCardioWorkout({ ...data, metrics: { strokeCount: 10, distance: 9 } })).record).toBeUndefined()
  })

  it('仅保留跑步机和楼梯机的实际步数，不把划次、踏频或步幅当成步数', async () => {
    const { record } = await finishCardioWorkout({
      ...workout(), machine: 'stair', metrics: { strideCount: 360 },
    })
    expect(record).toMatchObject({ steps: 360, calories: 0, caloriesReported: false })
    expect(machineSteps('treadmill', { strokeCount: 102 })).toBe(102)
    expect(machineSteps('stair', { strokeCount: 80 })).toBe(80)
    expect(machineSteps('stair', { strokeCount: 0, strideCount: 30 })).toBe(0)
    expect(machineSteps('treadmill', { cadence: 88, distance: 100 })).toBeUndefined()
    for (const machine of ['rower', 'ski', 'elliptical', 'spin', 'bike', 'upright'] as const) {
      expect(machineSteps(machine, { strokeCount: 42, strideCount: 24 })).toBeUndefined()
    }
    for (const invalid of [NaN, -1, Infinity, 2.5]) {
      expect(machineSteps('stair', { strideCount: invalid })).toBeUndefined()
    }
  })

  it.each([undefined, NaN, -1, Infinity, 0, 0.2])('区分热量缺测与有效零值 %s，保留零步', async calories => {
    const { record } = await finishCardioWorkout({
      ...workout(), metrics: { distance: 100, calories, strokeCount: 0 },
    })
    expect(record).toMatchObject({ steps: 0, calories: 0, caloriesReported: calories === 0 || calories === 0.2 })
  })

  it('counts repeated readings and real zeroes, skipping missing, invalid and zero heart rates', async () => {
    const data = workout()
    for (const reading of [
      { speed: 8, power: 38, cadence: 15, heartRate: 145 },
      { speed: 8, power: 38, cadence: 15, heartRate: 145 },
      { speed: 0, power: 0, cadence: 0, heartRate: 0 },
      { speed: -1, power: Infinity, cadence: NaN, heartRate: -1 },
      { heartRate: 130 }, {},
    ]) sampleCardio(data.samples, reading)
    const { record, stopUnconfirmed } = await finishCardioWorkout(data)
    expect(stopUnconfirmed).toBe(false)
    expect(data.stopDevice).toHaveBeenCalledExactlyOnceWith('treadmill', false, 'belt-a')
    expect(record).toEqual({
      id: 'run-1', date: data.workout.startedAt, endedAt: expect.any(String),
      machine: 'treadmill', mode: 'free', durationSec: 37, distanceM: 102,
      avgSpeed: 9.9, cadence: 10, power: 25, calories: 8, avgHr: 140,
      target: undefined, completed: true,
    })
  })

  it('uses sampled speed without distance and rounds averages to tenths before rounding whole metrics', async () => {
    const data = workout()
    for (let i = 0; i < 20; i++) {
      sampleCardio(data.samples, { speed: i === 0 ? 7.4 : 8, cadence: i < 9 ? 11 : 10 })
    }
    const { record } = await finishCardioWorkout({ ...data, machine: 'rower', metrics: { strokeCount: 10 } })
    expect(record).toMatchObject({ distanceM: 0, avgSpeed: 8, cadence: 11, avgHr: 0, power: 0 })
  })

  it.each([
    ['time', 90, false, 90, false],
    ['distance', 100, true, 100, true],
    ['interval', 480, true, 8, true],
  ] as const)('retains the FitBest %s target unit and completion state', async (mode, target, reached, stored, completed) => {
    const { record } = await finishCardioWorkout({ ...workout(), mode, target, reached })
    expect(record).toMatchObject({ mode, target: stored, completed })
  })

  it.each([5, 12])('keeps a calorie target local when consumption is %i kcal', async calories => {
    const data = workout()
    const { record } = await finishCardioWorkout({
      ...data, ...calorieProgress(10, calories), metrics: { ...data.metrics, calories },
    })
    expect(record).toMatchObject({ mode: 'free', target: undefined, completed: calories >= 10 })
  })

  it('keeps the original record on STOP failure and retries a local write without another STOP', async () => {
    const data = workout()
    data.stopDevice.mockRejectedValueOnce(new Error('no STOP response'))
    const { record, stopUnconfirmed } = await finishCardioWorkout(data)
    expect(stopUnconfirmed).toBe(true)
    expect(record).toMatchObject({ id: 'run-1', durationSec: 37, distanceM: 102 })
    const retry = await finishCardioWorkout({ ...data, metrics: {}, elapsed: 0, pendingRecord: record })
    expect(retry.record).toBe(record)
    expect(retry.stopUnconfirmed).toBe(false)
    expect(data.stopDevice).toHaveBeenCalledTimes(1)
  })

  it('freezes the last valid readings before STOP clears the console counters', async () => {
    const data = workout()
    sampleCardio(data.samples, { power: 100 })
    data.stopDevice.mockImplementation(async () => {
      data.metrics.distance = 0
      sampleCardio(data.samples, { power: 0 })
    })
    const { record } = await finishCardioWorkout(data)
    expect(record).toMatchObject({ distanceM: 102, power: 100 })
  })

  it.each([
    { connected: false, deviceId: 'belt-a' },
    { connected: true, deviceId: 'belt-b' },
    { connected: true, deviceId: undefined },
  ])('never sends STOP to a disconnected or different device ($connected, $deviceId)', async device => {
    const data = workout()
    const { record, stopUnconfirmed } = await finishCardioWorkout({ ...data, device })
    expect(stopUnconfirmed).toBe(true)
    expect(data.stopDevice).not.toHaveBeenCalled()
    expect(record?.id).toBe('run-1')
  })

  it('does not infer a missing session device identifier from the currently connected machine', async () => {
    const data = workout()
    const { record, stopUnconfirmed } = await finishCardioWorkout({
      ...data, workout: { id: data.workout.id, startedAt: data.workout.startedAt },
    })
    expect(stopUnconfirmed).toBe(true)
    expect(data.stopDevice).not.toHaveBeenCalled()
    expect(record?.id).toBe('run-1')
    expect(record).not.toHaveProperty('deviceId')
  })

  it('still stops the original machine below the minimum recording threshold', async () => {
    const data = workout()
    const { record, stopUnconfirmed } = await finishCardioWorkout({ ...data, elapsed: 9 })
    expect(record).toBeUndefined()
    expect(stopUnconfirmed).toBe(false)
    expect(data.stopDevice).toHaveBeenCalledExactlyOnceWith('treadmill', false, 'belt-a')
  })
})
