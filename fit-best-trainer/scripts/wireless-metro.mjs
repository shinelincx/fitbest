import { execFile, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const target = '192.168.0.23:5555'
const app = 'com.fitbest.www'
const port = 'tcp:8081'
const adb = async (...args) => (await run('adb', args, { timeout: 9000, windowsHide: true })).stdout
const device = (...args) => adb('-s', target, ...args)
const normalize = path => resolve(path).toLowerCase()

async function metro() {
  try {
    const r = await fetch('http://127.0.0.1:8081/status', { signal: AbortSignal.timeout(3500), redirect: 'error' })
    const project = r.headers.get('x-react-native-project-root')
    return r.ok && project && normalize(decodeURIComponent(project)) === normalize(resolve(root, 'native-app'))
      && (await r.text()).trim() === 'packager-status:running' ? 'ours' : 'occupied'
  } catch (error) {
    return error.cause?.code === 'ECONNREFUSED' ? 'missing' : 'busy'
  }
}

export function deviceState(list) {
  const row = list.split(/\r?\n/).find(line => line.trim().split(/\s+/)[0] === target)
  if (!row || /\soffline\b/.test(row)) return 'offline'
  return /\sdevice\s/.test(row) && /\bmodel:23078RKD5C\b/.test(row) ? 'ready' : 'blocked'
}

export function forwarding(list) {
  const line = list.split(/\r?\n/).find(row => row.trim().split(/\s+/).at(-2) === port)
  return !line ? 'missing' : line.trim().endsWith(' ' + port) ? 'ready' : 'occupied'
}

async function phoneProbe() {
  const status = await device('shell', "(printf 'GET /status HTTP/1.1\\r\\nHost: localhost\\r\\nConnection: close\\r\\n\\r\\n'; sleep 1) | toybox nc -w 3 127.0.0.1 8081")
  return phoneReady(status, resolve(root, 'native-app'))
}

export function phoneReady(status, expected) {
  const project = status.match(/X-React-Native-Project-Root: ([^\r\n]+)/i)?.[1]
  return !!project && status.includes('packager-status:running') && normalize(decodeURIComponent(project)) === normalize(expected)
}

async function recoverRedBox() {
  const focus = await device('shell', 'dumpsys window | grep mCurrentFocus')
  if (!focus.includes(app + '/')) return
  const xml = await device('exec-out', 'uiautomator', 'dump', '/dev/tty')
  if (xml.includes('package="' + app + '"') && xml.includes('Unable to load script') && xml.includes('RELOAD')) {
    await device('shell', 'am', 'broadcast', '-a', app + '.RELOAD_APP_ACTION', '-p', app)
  }
}

let lastStart = 0, missing = 0, nextProbe = 0, recovering = false, failedProbes = 0
async function check() {
  const host = await metro()
  if (host === 'missing') missing++
  else missing = 0
  if (host === 'occupied') return '8081 belongs to another project'
  let state = deviceState(await adb('devices', '-l'))
  if (state === 'offline') {
    recovering = true
    await adb('connect', target)
    state = deviceState(await adb('devices', '-l'))
  }
  if (state !== 'ready') return state
  const route = forwarding(await device('reverse', '--list'))
  if (route === 'occupied') return 'phone port occupied'
  if (host !== 'ours' || route === 'missing' || recovering || Date.now() >= nextProbe) {
    const pkg = await device('shell', 'dumpsys package ' + app + ' | grep versionName')
    if (!/versionName=\S+-metro\b/.test(pkg)) return 'waiting for Metro build'
  }
  if (host !== 'ours') {
    if (missing >= 2 && Date.now() - lastStart > 90000) {
      lastStart = Date.now()
      const proc = spawn('cmd.exe', ['/d', '/c', 'npm run preview:native -- --localhost --port 8081'], {
        cwd: root, windowsHide: true, stdio: 'ignore', detached: true,
      })
      proc.on('error', () => { lastStart = 0 })
      proc.unref()
    }
    return 'Metro ' + host
  }
  if (route === 'missing') {
    recovering = true
    await device('reverse', '--no-rebind', port, port)
  }
  if (recovering || Date.now() >= nextProbe) {
    if (!await phoneProbe()) {
      if (++failedProbes === 2 && await metro() === 'ours' && forwarding(await device('reverse', '--list')) === 'ready') {
        await device('reverse', port, port)
        failedProbes = 0
      }
      return 'phone probe failed'
    }
    failedProbes = 0
    nextProbe = Date.now() + 60000
    if (recovering) {
      console.log(new Date().toISOString(), 'phone to workspace Metro restored')
      await recoverRedBox()
    }
  }
  return 'ready'
}

async function watch() {
  let previous
  for (;;) {
    const status = await check().catch(() => 'wireless check failed')
    recovering = status !== 'ready'
    if (status !== previous) console.log(new Date().toISOString(), status)
    previous = status
    await delay(5000)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Only one watcher across local development sessions.
  const lock = createServer(socket => socket.destroy())
  lock.on('error', error => {
    if (error.code !== 'EADDRINUSE') throw error
    console.log('Watcher port already in use')
  })
  lock.listen(18781, '127.0.0.1', () => void watch())
}
