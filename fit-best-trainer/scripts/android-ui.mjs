import { execFileSync } from 'node:child_process'
import { access, cp } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'vite'

const { values } = parseArgs({
  options: {
    serial: { type: 'string' },
    'gradle-jar': { type: 'string' },
    'apksigner-jar': { type: 'string' },
    offline: { type: 'boolean' },
  },
})
const trainer = fileURLToPath(new URL('../', import.meta.url))
const android = join(trainer, 'android')
const assets = join(android, 'app/src/main/assets')
const publicAssets = join(assets, 'public')
const bundle = join(android, 'app/build/fitbest-ui')
const gradleJar = values['gradle-jar']
  ? resolve(values['gradle-jar'])
  : join(android, 'gradle/wrapper/gradle-wrapper.jar')
const signer = values['apksigner-jar'] && resolve(values['apksigner-jar'])
const debugKey = join(homedir(), '.android/debug.keystore')
const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : 'java'
const adbTarget = values.serial ? ['-s', values.serial] : []
const started = performance.now()
const elapsed = () => ((performance.now() - started) / 1000).toFixed(1)

function run(executable, args, cwd = trainer) {
  execFileSync(executable, args, { cwd, stdio: 'inherit' })
}

try {
  await access(join(assets, 'capacitor.config.json'))
  await access(join(publicAssets, 'index.html'))
} catch {
  throw new Error('First run npm run cap:sync:android from fit-best-trainer.')
}
if (signer) await access(debugKey)

const state = execFileSync('adb', [...adbTarget, 'get-state'], { encoding: 'utf8' }).trim()
if (state !== 'device') throw new Error('Connect an authorized Android device before building.')

process.chdir(trainer)
console.log('Checking and building updated UI...')
run(process.execPath, [join(trainer, 'node_modules/typescript/bin/tsc'), '-b'])
await build({ mode: 'native', publicDir: false, logLevel: 'warn', build: { outDir: bundle } })
console.log('UI build:', elapsed(), 'seconds')
await cp(bundle, publicAssets, { recursive: true })

const gradleArgs = ['-jar', gradleJar, ':app:assembleDebug']
if (values.offline) gradleArgs.push('--offline')
run(java, gradleArgs, android)

let apk = join(android, 'app/build/outputs/apk/debug/app-debug.apk')
if (signer) {
  const signedApk = join(android, 'app/build/fitbest-ui-signed.apk')
  run(java, [
    '-jar', signer, 'sign', '--ks', debugKey, '--ks-pass', 'pass:android',
    '--ks-key-alias', 'androiddebugkey', '--key-pass', 'pass:android', '--out', signedApk, apk,
  ])
  apk = signedApk
}

run('adb', [...adbTarget, 'install', '-r', apk])
run('adb', [...adbTarget, 'shell', 'am', 'start', '-W', '-n', 'com.ifitbest.app/.MainActivity'])
console.log('Build to device launch:', elapsed(), 'seconds')
