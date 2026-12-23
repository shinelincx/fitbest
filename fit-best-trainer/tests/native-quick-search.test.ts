import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startSearchRound } from '../src/platform/ble/searchRound'
import type { BluetoothSearchRequest } from '../src/platform/ble/searchRequest'
import type { BleDeviceRef } from '../src/platform/ble/types'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

function search(options: Partial<BluetoothSearchRequest> = {}, previous = Promise.resolve(), onClosing?: () => Promise<void>) {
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
  const round = startSearchRound({
    request: { quickStart: true, matches: device => device.name === 'bike', finish, ...options },
    transport: { startScan, stopScan }, previous, showAll: false,
    interacting: () => false, onDevices, onTimeout, onClosing,
  })
  return { round, startScan, stopScan, finish, onDevices, onTimeout,
    report: (device: BleDeviceRef) => receive(device, []), fail: () => fail(new Error('scan failed')) }
}

const bike = { id: 'bike-1', name: 'bike' }

it('stops an empty quick scan after 8s and ignores late advertisements and errors', async () => {
  const s = search()
  await vi.advanceTimersByTimeAsync(7999)
  s.report({ id: 'other' })
  expect(s.onTimeout).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(s.onTimeout).toHaveBeenCalledOnce()
  expect(s.stopScan).toHaveBeenCalledOnce()
  s.report(bike)
  s.fail()
  expect(s.onDevices).not.toHaveBeenCalled()
  expect(s.finish).not.toHaveBeenCalled()
  s.round.finish(null)
  await s.round.dispose()
  expect(s.finish).toHaveBeenCalledExactlyOnceWith(null, undefined)
  expect(s.stopScan).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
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
