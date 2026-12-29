import { expect, it } from 'vitest'
import { resolve } from 'node:path'
import { deviceState, forwarding, phoneReady } from '../scripts/wireless-metro.mjs'

it('only operates on the designated online wireless phone', () => {
  expect(deviceState('usb device model:23078RKD5C')).toBe('offline')
  expect(deviceState('192.168.0.23:5555 offline')).toBe('offline')
  expect(deviceState('192.168.0.23:5555 device model:other')).toBe('blocked')
  expect(deviceState('192.168.0.23:5555 device model:23078RKD5C transport_id:3')).toBe('ready')
})
it('detects a lost route and leaves other forwarding rules alone', () => {
  expect(forwarding('host-1 tcp:9000 tcp:8081')).toBe('missing')
  expect(forwarding('host-1 tcp:8081 tcp:9999')).toBe('occupied')
  expect(forwarding('host-1 tcp:8081 tcp:8081\r\n')).toBe('ready')
})
it('requires the project root and the Metro marker returned through the phone', () => {
  const path = resolve('native-app')
  const status = 'X-React-Native-Project-Root: ' + encodeURI(path) + '\r\r\npackager-status:running'
  expect(phoneReady(status, path)).toBe(true)
  expect(phoneReady(status, resolve('other'))).toBe(false)
  expect(phoneReady('packager-status:running', path)).toBe(false)
})
