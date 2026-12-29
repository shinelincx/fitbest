import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { advertisesHeartRate } from '../src/ble/heartRate'
import { identifyDevice } from '../src/ble/identify'
import { startSearchRound } from '../src/platform/ble/searchRound'
import type { BluetoothSearchRequest } from '../src/platform/ble/searchRequest'
import type { BleDeviceRef } from '../src/platform/ble/types'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

function search(options: Partial<BluetoothSearchRequest> = {}, previous = Promise.resolve(), onClosing?: () => Promise<void>, showAll = false,
  isForeground?: () => boolean) {
  let receive: (device: BleDeviceRef, services: string[]) => void
  let fail: (error: Error) => void
  const startScan = vi.fn(async (_services: string[], onDevice: typeof receive, onError: typeof fail) => {
    receive = onDevice
    fail = onError
  })
  const stopScan = vi.fn(async () => {})
  const finish = vi.fn()
  const onDevices = vi.fn()
  const onTimeout = vi.fn()
  const onHeartAttempt = vi.fn()
  const round = startSearchRound({
    request: { quickStart: true, matches: device => device.name === 'bike', finish, ...options },
    transport: { startScan, stopScan }, previous, showAll,
    interacting: () => false, onDevices, onTimeout, onHeartAttempt, onClosing, isForeground,
  })
  return { round, startScan, stopScan, finish, onDevices, onTimeout, onHeartAttempt,
    report: (device: BleDeviceRef, services: string[] = []) => receive(device, services), fail: () => fail(new Error('scan failed')) }
}

const bike = { id: 'bike-1', name: 'bike' }
const sensors = {
  quickStart: false, heartRate: true,
  matches: (_: BleDeviceRef, services: string[]) => advertisesHeartRate(services),
}

it('shows unnamed HRS advertisements without selecting or connecting a nearby sensor', async () => {
  const scan = search(sensors)
  await vi.advanceTimersByTimeAsync(1)
  scan.report(bike, ['1826'])
  scan.report({ id: 'wrist' }, ['180D'])
  await vi.advanceTimersByTimeAsync(8000)
  expect(scan.onDevices).toHaveBeenCalledExactlyOnceWith([{ id: 'wrist' }])
  expect(scan.finish).not.toHaveBeenCalled()
  await scan.round.finish(null)
  expect(scan.finish).toHaveBeenCalledExactlyOnceWith(null, undefined)
  expect(vi.getTimerCount()).toBe(0)
})

it('stops an empty HRS search at 8s and permits explicit discovery without advertised services', async () => {
  const first = search(sensors)
  await vi.advanceTimersByTimeAsync(1)
  first.report({ id: 'wrist' })
  await vi.advanceTimersByTimeAsync(7999)
  expect(first.onTimeout).toHaveBeenCalledOnce()
  expect(first.onDevices).not.toHaveBeenCalled()
  expect(first.stopScan).toHaveBeenCalledOnce()
  const fallback = search({ ...sensors, isInUse: device => device.id === bike.id }, first.round.dispose(), undefined, true)
  await vi.advanceTimersByTimeAsync(1)
  fallback.report(bike, ['180D'])
  expect(fallback.onDevices).not.toHaveBeenCalled()
  fallback.report({ id: 'wrist' })
  expect(fallback.onDevices).toHaveBeenCalledExactlyOnceWith([{ id: 'wrist' }])
  expect(fallback.finish).not.toHaveBeenCalled()
  await fallback.round.finish(null)
  expect(vi.getTimerCount()).toBe(0)
})

it('shows the 8s retry hint but keeps the machine scan open for late advertisements', async () => {
  const s = search()
  await vi.advanceTimersByTimeAsync(7999)
  s.report({ id: 'other' })
  expect(s.onTimeout).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(s.onTimeout).toHaveBeenCalledOnce()
  expect(s.stopScan).not.toHaveBeenCalled()
  s.report(bike)
  expect(s.onDevices).toHaveBeenCalledWith([bike])
  expect(s.finish).not.toHaveBeenCalled()
  s.round.finish(null)
  await s.round.dispose()
  expect(s.finish).toHaveBeenCalledExactlyOnceWith(null, undefined)
  expect(s.stopScan).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it.each([true, false])('distinguishes a permission prompt from leaving the app (returned: %s)', async returned => {
  let active = true
  let grant!: () => void
  const s = search({}, Promise.resolve(), undefined, false, () => active)
  const start = s.startScan.getMockImplementation()!
  s.startScan.mockImplementation(async (...args) => {
    await new Promise<void>(resolve => { grant = resolve })
    await start(...args)
  })
  await vi.advanceTimersByTimeAsync(1)
  active = false
  s.round.background()
  active = returned
  grant()
  await vi.advanceTimersByTimeAsync(1)
  s.report(bike)
  if (returned) {
    expect(s.onDevices).toHaveBeenCalledWith([bike])
    expect(s.finish).not.toHaveBeenCalled()
    active = false
    s.round.background()
  } else expect(s.onDevices).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(s.finish).toHaveBeenCalledExactlyOnceWith(null, undefined)
  expect(s.stopScan).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('preserves name and RSSI from different advertisements of the same machine', async () => {
  const s = search({ matches: device => device.name === 'YJ01-S7Pro-000007' })
  await vi.advanceTimersByTimeAsync(1)
  s.report({ id: 'a', localName: 'YJ01-S7Pro-000007', rssi: -80 })
  s.report({ id: 'a', rssi: -63 })
  await vi.advanceTimersByTimeAsync(3000)
  expect(s.onDevices).toHaveBeenLastCalledWith([{ id: 'a', name: 'YJ01-S7Pro-000007', localName: 'YJ01-S7Pro-000007', rssi: -63 }])
  await s.round.dispose()
})

it('does not hide a spin bike as a smart pin when no server rule matches', () => {
  expect(identifyDevice('Spin Bike')).toBe('spin')
  expect(identifyDevice('SPIN-01')).toBe('spin')
  expect(identifyDevice('SmartPin')).toBe('pin')
  expect(identifyDevice('FB-PN-spin')).toBe('pin')
})

it('keeps matching devices selectable and never chooses a bike automatically', async () => {
  const s = search()
  await vi.advanceTimersByTimeAsync(1)
  s.report(bike)
  s.report({ ...bike, rssi: -55 })
  await vi.advanceTimersByTimeAsync(8000)
  expect(s.onDevices).toHaveBeenLastCalledWith([{ ...bike, rssi: -55 }])
  expect(s.stopScan).not.toHaveBeenCalled()
  expect(s.finish).not.toHaveBeenCalled()
  s.round.finish(bike)
  s.round.finish(null)
  await s.round.dispose()
  expect(s.finish).toHaveBeenCalledExactlyOnceWith(bike, undefined)
  expect(s.stopScan).toHaveBeenCalledOnce()
})

it('waits for the previous scan to stop before retrying and discards the old callbacks', async () => {
  const onClosing = vi.fn(async () => {})
  const first = search({}, undefined, onClosing)
  let release!: () => void
  first.stopScan.mockImplementation(() => new Promise<void>(resolve => { release = resolve }))
  await vi.advanceTimersByTimeAsync(8000)
  expect(onClosing).not.toHaveBeenCalled()
  const second = search({}, first.round.dispose())
  await vi.advanceTimersByTimeAsync(10)
  expect(second.startScan).not.toHaveBeenCalled()
  release()
  await vi.advanceTimersByTimeAsync(1)
  expect(second.startScan).toHaveBeenCalledOnce()
  first.report(bike)
  first.round.finish(null)
  expect(onClosing).not.toHaveBeenCalled()
  expect(first.finish).not.toHaveBeenCalled()
  expect(first.onDevices).not.toHaveBeenCalled()
  second.report(bike)
  expect(second.onDevices).toHaveBeenCalledExactlyOnceWith([bike])
  second.round.finish(null)
  await second.round.dispose()
  expect(vi.getTimerCount()).toBe(0)
})

it.each([true, false])('closes once and waits for both dismissal and scan cleanup (scan stops first: %s)', async scanFirst => {
  let releaseScan!: () => void
  let releaseSheet!: () => void
  const onClosing = vi.fn(() => new Promise<void>(resolve => { releaseSheet = resolve }))
  const s = search({}, undefined, onClosing)
  s.stopScan.mockImplementation(() => new Promise<void>(resolve => { releaseScan = resolve }))
  await vi.advanceTimersByTimeAsync(1)
  const completed = s.round.finish(bike)
  s.round.finish(null)
  s.report(bike)
  s.fail()
  await vi.advanceTimersByTimeAsync(0)
  expect(onClosing).toHaveBeenCalledOnce()
  expect(s.stopScan).toHaveBeenCalledOnce()
  expect(s.onDevices).not.toHaveBeenCalled()
  expect(s.finish).not.toHaveBeenCalled()

  const [first, last] = scanFirst ? [releaseScan, releaseSheet] : [releaseSheet, releaseScan]
  first()
  await vi.advanceTimersByTimeAsync(10000)
  expect(s.finish).not.toHaveBeenCalled()
  expect(s.onTimeout).not.toHaveBeenCalled()
  last()
  await completed
  expect(s.finish).toHaveBeenCalledExactlyOnceWith(bike, undefined)
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['throw', 'reject'])('preserves the scan error if dismissal fails by %s', async failure => {
  const s = search({}, undefined, () => {
    const error = new Error('animation interrupted')
    if (failure === 'throw') throw error
    return Promise.reject(error)
  })
  await vi.advanceTimersByTimeAsync(1)
  s.fail()
  await vi.advanceTimersByTimeAsync(0)
  expect(s.stopScan).toHaveBeenCalledOnce()
  expect(s.finish).toHaveBeenCalledExactlyOnceWith(null, new Error('scan failed'))
})

it('clears the timeout on cancellation and never selects a late result', async () => {
  const s = search()
  await vi.advanceTimersByTimeAsync(100)
  s.round.finish(null)
  s.report(bike)
  await vi.advanceTimersByTimeAsync(9000)
  expect(s.onTimeout).not.toHaveBeenCalled()
  expect(s.finish).toHaveBeenCalledExactlyOnceWith(null, undefined)
  expect(s.onDevices).not.toHaveBeenCalled()
  expect(s.stopScan).toHaveBeenCalledOnce()
})

it('retains the ordinary 30s hint and exact label auto-selection', async () => {
  const manual = search({ quickStart: false })
  await vi.advanceTimersByTimeAsync(29999)
  expect(manual.onTimeout).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(manual.onTimeout).toHaveBeenCalledOnce()
  expect(manual.stopScan).not.toHaveBeenCalled()
  await manual.round.dispose()
  const label = search({ quickStart: false, autoSelect: true })
  await vi.advanceTimersByTimeAsync(1)
  label.report(bike)
  await label.round.dispose()
  expect(label.finish).toHaveBeenCalledExactlyOnceWith(bike, undefined)
})

it('keeps the heart picker open during setup and retries without another scan', async () => {
  const band = { id: 'band' }
  let fail!: () => void
  const connectHeart = vi.fn().mockImplementationOnce(() => new Promise<void>((_, reject) => {
    fail = () => reject(new Error('setup failed'))
  })).mockResolvedValueOnce(undefined)
  const scan = search({ ...sensors, connectHeart })
  await vi.advanceTimersByTimeAsync(1)
  scan.report(band, ['180d'])
  const first = scan.round.finish(band)
  await vi.advanceTimersByTimeAsync(0)
  expect(scan.onHeartAttempt).toHaveBeenCalledWith(band, false)
  expect(scan.stopScan).toHaveBeenCalledBefore(connectHeart)
  await scan.round.finish(band)
  await scan.round.finish(null)
  expect(connectHeart).toHaveBeenCalledOnce()
  expect(scan.finish).not.toHaveBeenCalled()
  fail()
  await first
  expect(scan.onHeartAttempt).toHaveBeenLastCalledWith(band, true)
  expect(scan.finish).not.toHaveBeenCalled()
  await scan.round.finish(band)
  expect(scan.startScan).toHaveBeenCalledOnce()
  expect(connectHeart).toHaveBeenCalledTimes(2)
  expect(scan.finish).toHaveBeenCalledExactlyOnceWith(band, undefined)
})
