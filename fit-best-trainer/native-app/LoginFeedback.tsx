import { useRef, useState, type ComponentRef } from 'react'
import {
  Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput,
  useWindowDimensions, View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { BottomSheet } from './BottomSheet'
import { DetailHeader, detailStyles as ui } from './DetailUI'

const topics = ['设备连接问题', '订阅问题', '账户问题', '设备日志捕获'] as const
type Topic = typeof topics[number]

function TopicPicker({ value, onSelect, onClose }: {
  value?: Topic; onSelect: (topic: Topic) => void; onClose: () => void
}) {
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const step = 48
  const padding = height < 480 ? step : step * 2
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  const [initial] = useState(() => ({ x: 0, y: value ? topics.indexOf(value) * step : 0 }))
  const [selected, setSelected] = useState<Topic>(value ?? topics[0])
  return <BottomSheet onClose={onClose}>
    {close => <>
      <View style={styles.handle}/>
      <View style={{ height: padding * 2 + step }}>
        <View style={[styles.selection, { top: padding, height: step }]}/>
        <ScrollView ref={list} contentOffset={initial} contentContainerStyle={{ paddingVertical: padding }}
          showsVerticalScrollIndicator={false} bounces={false} snapToInterval={step} decelerationRate="fast"
          scrollEventThrottle={16} onScroll={event => {
            const index = Math.round(event.nativeEvent.contentOffset.y / step)
            if (topics[index]) setSelected(topics[index])
          }}>
          {topics.map((topic, index) => <Pressable key={topic} accessibilityRole="radio"
            accessibilityState={{ checked: selected === topic }} style={[styles.option, { height: step }]}
            onPress={() => {
              list.current?.scrollTo({ y: index * step, animated: false })
              setSelected(topic)
            }}>
            <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.optionText, selected === topic && styles.active]}>
              {t(topic)}
            </Text>
          </Pressable>)}
        </ScrollView>
      </View>
      <Pressable accessibilityRole="button" style={[ui.primary, styles.action]}
        onPress={() => close(() => onSelect(selected))}>
        <Text style={ui.primaryText}>{t('确定')}</Text>
      </Pressable>
    </>}
  </BottomSheet>
}

export default function LoginFeedback({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [topic, setTopic] = useState<Topic>()
  const [selecting, setSelecting] = useState(false)
  return <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
    <SafeAreaView style={ui.screen}>
      <DetailHeader title={t('问题反馈')} onBack={onClose}/>
      <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View style={styles.card}>
            <Pressable accessibilityRole="button" style={styles.topic}
              accessibilityLabel={t('我的反馈主题')} accessibilityValue={{ text: topic ? t(topic) : '' }}
              onPress={() => { Keyboard.dismiss(); setSelecting(true) }}>
              <Text style={styles.required}>*</Text>
              <Text style={styles.topicLabel}>{t(topic ?? '我的反馈主题')}</Text>
              <ChevronRight size={18} color="#999"/>
            </Pressable>
            <TextInput multiline textAlignVertical="top" style={styles.message}
              accessibilityLabel={t('描述你遇到的问题或建议')}/>
          </View>
          <Text style={styles.title}>{t('联系方式')}</Text>
          <Text style={styles.hint}>{t('输入邮箱地址以便我们能够与您联系')}</Text>
          <TextInput style={styles.email} placeholder={t('邮箱账号')} placeholderTextColor="#999"
            accessibilityLabel={t('邮箱账号')} autoCapitalize="none" autoCorrect={false}
            keyboardType="email-address" returnKeyType="done"/>
        </ScrollView>
        <Pressable accessibilityRole="button" disabled style={[ui.primary, styles.action]}>
          <Text style={ui.primaryText}>{t('提交')}</Text>
        </Pressable>
      </KeyboardAvoidingView>
      {selecting && <TopicPicker value={topic} onSelect={setTopic} onClose={() => setSelecting(false)}/>}
    </SafeAreaView>
  </Modal>
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  content: { paddingHorizontal: 15, paddingTop: 18, paddingBottom: 24 },
  card: { backgroundColor: 'white', borderRadius: 12, paddingHorizontal: 15, paddingBottom: 18 },
  topic: { flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: 5, borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e9e9ec' },
  required: { fontSize: 16, color: '#f62839' },
  topicLabel: { flex: 1, fontSize: 16, fontWeight: '500', color: '#111' },
  message: { marginTop: 28, height: 205, fontSize: 16, padding: 12, backgroundColor: '#f8f8f8', borderRadius: 9, color: '#111' },
  title: { marginTop: 37, fontSize: 17, lineHeight: 24, fontWeight: '700', color: '#111' },
  hint: { marginTop: 12, fontSize: 14, lineHeight: 20, color: '#999' },
  email: { marginTop: 8, backgroundColor: 'white', minHeight: 56, paddingHorizontal: 15, borderRadius: 12, color: '#111', fontSize: 16 },
  action: { marginHorizontal: 22, marginTop: 12, marginBottom: 18, minHeight: 56, backgroundColor: '#f62839' },
  handle: { height: 5, width: 50, borderRadius: 3, backgroundColor: '#ddd', marginVertical: 12, alignSelf: 'center' },
  selection: { position: 'absolute', left: 15, right: 15, borderRadius: 10, backgroundColor: '#f8f8f8' },
  option: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  optionText: { fontSize: 16, color: '#999' },
  active: { color: '#111', fontWeight: '600', fontSize: 19 },
})
