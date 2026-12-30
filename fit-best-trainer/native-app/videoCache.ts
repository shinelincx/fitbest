// Only Expo Video owns these files. Backups and unsynced records may share the app cache directory.
function video() {
  return require('expo-video') as typeof import('expo-video')
}

export function readVideoCache() {
  try {
    const bytes = video().getCurrentVideoCacheSize()
    return Number.isFinite(bytes) && bytes >= 0 ? bytes : undefined
  } catch { return undefined }
}

export async function clearVideoCache() {
  await video().clearVideoCacheAsync()
}
