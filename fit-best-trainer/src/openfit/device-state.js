import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'

function pathFor(id) {
  return 'fitbest-openfit-' + encodeURIComponent(id) + '.json'
}

export async function readDeviceState(id) {
  const path = pathFor(id)
  async function read(path) {
    try {
      const file = await Filesystem.readFile({ path, directory: Directory.Data, encoding: Encoding.UTF8 })
      return JSON.parse(file.data)
    } catch {
      return null
    }
  }
  const [main, pending] = await Promise.all([read(path), read(path + '.next')])
  return pending?.savedAt > (main?.savedAt || 0) ? pending : main
}

export async function writeDeviceState(id, document) {
  const path = pathFor(id)
  const temp = path + '.next'
  await Filesystem.writeFile({ path: temp, directory: Directory.Data, data: JSON.stringify(document), encoding: Encoding.UTF8 })
  await Filesystem.rename({ from: temp, to: path, directory: Directory.Data, toDirectory: Directory.Data })
}
