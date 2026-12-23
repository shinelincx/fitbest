import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Link2 from 'lucide-react-native/icons/link-2'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { parseShareLink, type ShareLink } from './shareLink'

export default function OpenShare({ onOpen, onClose }: { onOpen: (link: ShareLink) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const [link, setLink] = useState('')
  const [failed, setFailed] = useState(false)
  function open() {
    const share = parseShareLink(link.trim().split(/\r?\n/).at(-1) ?? '')
    if (share) onOpen(share)
    else setFailed(true)
  }
  return <View style={ui.screen}>
    <DetailHeader title={t('打开分享链接')} onBack={onClose} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={ui.content}>
      <View style={ui.card}>
        <View style={ui.row}>
          <View style={styles.icon}><Link2 size={22} color="#fff" /></View>
          <Text style={ui.section}>{t('FitBest 分享链接')}</Text>
        </View>
        <TextInput accessibilityLabel={t('FitBest 分享链接')} autoCapitalize="none" autoCorrect={false}
          placeholder={t('粘贴完整链接')} placeholderTextColor="#999" multiline value={link}
          style={[ui.input, styles.input]} maxLength={1050000} selectionColor="#fb2637"
          onChangeText={value => { setLink(value); setFailed(false) }} />
        {failed && <Text accessibilityRole="alert" style={ui.error}>{t('链接无效或内容不完整，请重新复制。')}</Text>}
        <Text style={ui.muted}>{t('粘贴 FitBest 训练成绩或周报链接。查看分享不会将记录加入你的训练历史。')}</Text>
      </View>
      <Pressable accessibilityRole="button" disabled={!link.trim()} style={[ui.primary, !link.trim() && styles.disabled]} onPress={open}>
        <Text style={ui.primaryText}>{t('查看成绩')}</Text>
      </Pressable>
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  icon: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#00cbb2', alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 146, maxHeight: 220, textAlignVertical: 'top' },
  disabled: { backgroundColor: '#d9dfe5' },
})
