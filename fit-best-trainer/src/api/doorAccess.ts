export type Credential = { id: string; kind: 'face' | 'card'; state: string; card_hint: string | null }
export type Grant = {
  id: string; gym_name: string; state: string; allowed: boolean
  expires_at: string | null; face_state: string | null; card_state: string | null
}
export type DoorAccessSnapshot = { phoneReady: boolean; faceId?: string | null; cardHints?: string[]; requests: Credential[]; grants: Grant[] }

export const doorStatusLabels: Record<string, string> = {
  pending: '待审核', approved: '审核已通过', rejected: '未通过', withdrawn: '已撤回',
  queued: '等待下发', syncing: '下发中', active: '已生效', partial: '部分凭证已生效',
  failed: '下发失败', revoking: '待撤销', revoked: '已撤销',
}
export const faceQualityLabels: Record<string, string> = {
  NO_FACE: '请让面部完整进入画面', MULTIPLE_FACES: '请确保画面内只有一人',
  FACE_FRAMING: '请靠近相机并把面部放在画面中央', LIGHTING: '请调整光线，避免逆光或过亮',
  BLUR: '请保持手机稳定并重新对焦', POSE: '请正视相机，保持头部端正',
}
