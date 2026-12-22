import NfcManager, { Ndef, NfcTech } from 'react-native-nfc-manager'

let active = false

export async function readTextOnce(signal: AbortSignal): Promise<string> {
  signal.throwIfAborted?.()
  if (active) throw new Error('正在读取 NFC，请稍后重试。')
  active = true
  const abort = () => { void NfcManager.cancelTechnologyRequest().catch(() => undefined) }
  signal.addEventListener('abort', abort, { once: true })
  try {
    if (!(await NfcManager.isSupported(NfcTech.Ndef))) throw new Error('当前设备不支持 NFC，请使用搜索或扫码')
    await NfcManager.start()
    if (!(await NfcManager.isEnabled())) throw new Error('NFC 未开启，请在系统设置中开启后重试')
    if (signal.aborted) throw new Error('已取消 NFC 读取。')
    await NfcManager.requestTechnology(NfcTech.Ndef, { alertMessage: '请靠近器械 NFC 标签' })
    const tag = await NfcManager.getTag()
    for (const record of tag?.ndefMessage ?? []) {
      const bytes = Uint8Array.from(record.payload)
      const text = Ndef.isType(record, Ndef.TNF_WELL_KNOWN, Ndef.RTD_URI)
        ? Ndef.uri.decodePayload(bytes)
        : Ndef.isType(record, Ndef.TNF_WELL_KNOWN, Ndef.RTD_TEXT)
          ? Ndef.text.decodePayload(bytes) : ''
      if (signal.aborted) throw new Error('已取消 NFC 读取。')
      if (text.trim()) return text.trim()
    }
    throw new Error('无法识别的器械标签')
  } finally {
    signal.removeEventListener('abort', abort)
    await NfcManager.cancelTechnologyRequest().catch(() => undefined)
    active = false
  }
}
