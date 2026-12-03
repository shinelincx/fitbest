import http from './http'

export type ReleasePlatform = 'ios' | 'android'
export type ReleaseStatus = 'draft' | 'enabled' | 'disabled'

type Version = { versionName: string; buildNumber: number }
export type ReleaseContent = Version & { notes: Record<string, string> }
export type AppRelease = ReleaseContent & {
  id: number
  platform: ReleasePlatform
  status: ReleaseStatus
  revision: number
  createdAt: string
}

export type AppReleaseChannel = {
  platform: ReleasePlatform
  downloadUrl: string | null
  revision: number
  effectiveVersion: Version | null
}

type ReleaseList = { channels: AppReleaseChannel[]; items: AppRelease[]; total: number }
const path = '/admin/system/app-releases'

export const appReleasesApi = {
  list: (platform: ReleasePlatform, page: number, pageSize: number, signal: AbortSignal) =>
    http.get<ReleaseList>(path, { params: { platform, page, pageSize }, signal }),
  create: (platform: ReleasePlatform, content: ReleaseContent) =>
    http.post<AppRelease>(path, { platform, content }),
  edit: (release: AppRelease, content: ReleaseContent) =>
    http.put<AppRelease>(`${path}/${release.id}`, { revision: release.revision, content }),
  setEnabled: (release: AppRelease, enabled: boolean) =>
    http.put<AppRelease>(`${path}/${release.id}/status`, { revision: release.revision, enabled }),
  saveDownload: (channel: AppReleaseChannel, downloadUrl: string) =>
    http.put<void>(`${path}/channels/${channel.platform}`, { revision: channel.revision, downloadUrl }),
}
