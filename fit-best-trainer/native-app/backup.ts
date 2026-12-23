import { parseSessionBackup } from '../src/api'
import { parseStrengthBackup } from '../src/utils/parseStrengthBackup'
import type { ProfilePatch } from '../src/utils/auth'

// Original Web/Capacitor backups contain either an array of cardio sessions
// or a v2 envelope. Never restore account IDs, credentials or arbitrary keys.
export function parseBackup(raw: string, cloudOwner?: string) {
  const data = JSON.parse(raw)
  const list = Array.isArray(data) ? data : data?.sessions
  if (!Array.isArray(list) || (data.app !== undefined && data.app !== 'fit-best')) {
    throw new Error('请选择 FitBest 导出的训练备份文件。')
  }
  if (data.cloudOwner !== undefined && data.cloudOwner !== cloudOwner) {
    throw new Error('此备份属于其他云端账号，请切换至导出备份的账号。')
  }
  const sessions = parseSessionBackup(list)
  const strength = parseStrengthBackup(data.strengthSessions)
  const profile = data.profile
  const patch: ProfilePatch = {}
  if (profile && typeof profile === 'object') {
    if (typeof profile.nickname === 'string' && profile.nickname.trim()) patch.nickname = profile.nickname.trim()
    if (['male', 'female', 'other'].includes(profile.gender)) patch.gender = profile.gender
    for (const key of ['birthYear', 'heightCm', 'weightKg', 'goalSessions', 'goalMinutes'] as const) {
      if (Number.isFinite(profile[key]) && profile[key] >= 0) patch[key] = profile[key]
    }
  }
  return { sessions, strength, profile: Object.keys(patch).length ? patch : undefined }
}
