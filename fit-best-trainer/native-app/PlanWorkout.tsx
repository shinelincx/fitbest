import { randomUUID } from 'expo-crypto'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Play from 'lucide-react-native/icons/play'
import Check from 'lucide-react-native/icons/check'
import ChevronUp from 'lucide-react-native/icons/chevron-up'
import Plus from 'lucide-react-native/icons/plus'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { OrderBadge, PlanFooter } from './PlanUI'
import { copyRowAt, isTimed, setUnitsTotal, setsDoneActive } from '../src/openfit/upstream/frontend/src/lib/history.js'
import { hasCompletedWork, isWarmupRow, markWarmupEdited, setSideField } from '../src/openfit/upstream/frontend/src/lib/workout-model.js'
import { localData } from '../src/platform/localData'
import { useTrainingAwake } from './useTrainingAwake'
import PlanMedia from './PlanMedia'
import { getHttpsApiOrigin } from '../src/api/client'
import {
  exerciseMedia, finishSession, newSession, rowFields, toggleSet, type Field, type Routine, type Schedule,
  type Session, type Side, type Workout,
} from './planModel'

type Props = {
  routine: Routine
  state: Schedule
  draftKey: string
  draft?: Session
  displayName: (id: string) => string
  onSave: (workout: Workout, unit: Schedule['unit']) => void
  onExit: () => void
}

function SetField({ label, field, value, editable, onEdit }: {
  label: string; field: Field; value?: number; editable: boolean; onEdit: (text: string) => void
}) {
  const [text, setText] = useState(() => value == null ? '' : String(value))
  function change(input: string) {
    const valid = field === 'r' ? /^\d*$/.test(input) : /^\d*(?:[.,]\d*)?$/.test(input)
    if (!valid || !Number.isFinite(Number(input.replace(',', '.')))) return
    setText(input)
    onEdit(input)
  }
  return <TextInput style={styles.input} accessibilityLabel={label} keyboardType={field === 'r' ? 'number-pad' : 'decimal-pad'}
    value={text} editable={editable} onChangeText={change} />
}

function RestTimer({ until, onSkip }: { until: number; onSkip: () => void }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => {
      const time = Date.now()
      setNow(time)
      if (time >= until) clearInterval(timer)
    }, 500)
    return () => clearInterval(timer)
  }, [until])
  const left = Math.max(0, Math.ceil((until - now) / 1000))
  return <Pressable style={styles.rest} accessibilityRole="button" onPress={onSkip}>
    <Text style={styles.strong}>{left ? '组间休息 · ' + left + ' 秒' : '休息结束'}</Text>
    <Text>{left ? '跳过' : '知道了'}</Text>
  </Pressable>
}

export default function PlanWorkout({ routine, state, draftKey, draft, displayName, onSave, onExit }: Props) {
  const { t } = useTranslation()
  const [session, setSession] = useState<Session>(() => draft ?? newSession(state, routine, randomUUID()))
  const saving = useRef(false)
  const [error, setError] = useState('')
  const warned = useRef(false)
  const [preview, setPreview] = useState<number>()
  const unit = session.unit ?? state.unit ?? 'kg'
  const labels = { w: unit, r: '次数', sec: '秒', min: '分钟', speed: '速度' }
  const done = setsDoneActive(session)
  const total = setUnitsTotal(session.entries)
  useTrainingAwake(state.keepAwake !== false)

  const persist = useCallback(() => {
    try {
      localData.setItem(draftKey, JSON.stringify(session))
      warned.current = false
      return true
    } catch {
      if (!warned.current) Alert.alert('草稿写入失败', '请检查本机剩余空间后重试。')
      warned.current = true
      return false
    }
  }, [session, draftKey])

  const leave = useCallback(() => {
    if (saving.current) return
    warned.current = false
    if (persist()) onExit()
  }, [persist, onExit])

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { leave(); return true })
    return () => subscription.remove()
  }, [leave])

  useEffect(() => {
    // Synchronous SQLite write keeps the last completed set if the app is immediately backgrounded.
    persist()
  }, [persist])

  function edit(i: number, j: number, side: Side | null, field: Field, text: string) {
    const parsed = text.trim() ? Number(text.replace(',', '.')) : undefined
    setError('')
    setSession(current => {
      const entries = current.entries.slice()
      const sets = entries[i].sets.slice()
      const old = sets[j]
      const row = side ? setSideField(old, side, field, parsed) : { ...old, [field]: parsed }
      sets[j] = markWarmupEdited(row, field)
      entries[i] = { ...entries[i], sets }
      return { ...current, entries }
    })
  }

  function toggle(i: number, j: number, side: Side | null) {
    try {
      const updated = toggleSet(session, i, j, side, state)
      setSession(updated)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '请检查训练数据。')
    }
  }

  function changeSets(i: number, add: boolean) {
    setSession(current => {
      const entries = current.entries.slice()
      const sets = entries[i].sets
      entries[i] = { ...entries[i], sets: add ? copyRowAt(sets, sets.length - 1) : sets.slice(0, -1) }
      return { ...current, entries }
    })
  }

  function save() {
    if (saving.current) return
    saving.current = true
    try {
      const workout = finishSession(session)
      onSave(workout, unit)
      localData.removeItem(draftKey)
    } catch (reason) {
      saving.current = false
      setError(reason instanceof Error ? reason.message : '保存训练失败，请重试。')
    }
  }

  function finish() {
    if (!done || done === total) return save()
    Alert.alert('结束本次训练？', '已完成 ' + done + ' / ' + total + ' 组，未完成的组不计入训练量。', [
      { text: '继续训练', style: 'cancel' }, { text: '保存已完成的组', onPress: save },
    ])
  }

  return <View style={ui.screen}>
    <DetailHeader title={session.name} onBack={leave} />
    <View style={styles.header}>
      <View style={ui.row}>
        <Text style={styles.progress}>{done}<Text style={styles.total}> / {total} {t('组')}</Text></Text>
        <Pressable accessibilityRole="button" style={styles.saveDraft} onPress={leave}><Text style={styles.link}>{t('保存草稿并返回')}</Text></Pressable>
      </View>
      <View style={styles.track}><View style={[styles.fill, { width: total ? `${Math.min(100, done / total * 100)}%` : 0 }]} /></View>
      {!!session.restUntil && <RestTimer until={session.restUntil} onSkip={() => setSession({ ...session, restUntil: undefined })} />}
    </View>
    <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
      {session.entries.map((entry, i) => {
        const last = entry.sets.at(-1)
        const removable = entry.sets.filter(row => !isWarmupRow(row)).length > 1 && !hasCompletedWork(last)
        return <View key={i} style={ui.card}>
          <View style={ui.row}>
            <OrderBadge index={i} />
            <Text style={[ui.section, styles.grow]}>{displayName(entry.id)}{entry.sg ? ' · ' + t('超级组') : ''}</Text>
            {exerciseMedia(entry.id, state, getHttpsApiOrigin()) && <Pressable accessibilityRole="button"
              accessibilityLabel={t(preview === i ? '收起动作演示' : '查看动作演示')}
              accessibilityState={{ expanded: preview === i }} style={styles.play}
              onPress={() => setPreview(preview === i ? undefined : i)}>
              {preview === i ? <ChevronUp size={20} color="#fb2637" /> : <Play size={17} color="#fb2637" fill="#fb2637" />}
            </Pressable>}
          </View>
          {preview === i && <PlanMedia id={entry.id} name={displayName(entry.id)} state={state} />}
          {entry.sets.map((row, j) => <View key={j} style={styles.set}>
            <Text style={styles.setTitle}>{isWarmupRow(row) ? t('热身') : t('第 {{num}} 组', { num: j + 1 })}{isTimed(entry.target) ? ' · ' + t('计时') : ''}</Text>
            {(row.sides ? (['L', 'R'] as const) : [null]).map(side => {
              const values = side ? row.sides?.[side] : row
              return <View key={side ?? 'set'} style={styles.row}>
                {side && <Text style={styles.side}>{t(side === 'L' ? '左' : '右')}</Text>}
                {rowFields(entry, row).map(field => <View key={field} style={styles.field}>
                  <Text style={styles.fieldLabel}>{t(labels[field])}</Text>
                  <SetField field={field} value={values?.[field]} editable={!values?.done}
                    label={displayName(entry.id) + ' ' + t('第 {{num}} 组', { num: j + 1 }) + ' ' + t(labels[field])}
                    onEdit={value => edit(i, j, side, field, value)} />
                </View>)}
                <Pressable style={[styles.button, values?.done && styles.done]} accessibilityRole="button"
                  accessibilityLabel={t(values?.done ? '撤销' : '完成')} onPress={() => toggle(i, j, side)}>
                  {values?.done && <Check size={17} color="#fff" strokeWidth={2.7} />}
                  <Text style={values?.done ? styles.white : styles.link}>{t(values?.done ? '撤销' : '完成')}</Text>
                </Pressable>
              </View>
            })}
          </View>)}
          <View style={ui.row}>
            <Pressable accessibilityRole="button" style={styles.add} onPress={() => changeSets(i, true)}>
              <Plus size={15} color="#fb2637" /><Text style={styles.link}>{t('加一组')}</Text>
            </Pressable>
            {removable && <Pressable accessibilityRole="button" style={styles.add} onPress={() => changeSets(i, false)}>
              <Text style={ui.muted}>{t('移除末组')}</Text>
            </Pressable>}
          </View>
        </View>
      })}
      <View style={ui.card}>
        <Text style={ui.section}>{t('训练备注')}</Text>
        <TextInput multiline maxLength={500} style={[ui.input, styles.note]} placeholder={t('训练备注（可选）')} accessibilityLabel={t('训练备注')}
          placeholderTextColor="#999" value={session.note ?? ''} onChangeText={note => setSession(current => ({ ...current, note }))} />
      </View>
      <Pressable style={ui.secondary} accessibilityRole="button"
        onPress={() => Alert.alert(t('放弃训练？'), t('本次训练草稿将删除。'), [
          { text: t('继续训练'), style: 'cancel' }, { text: t('放弃'), style: 'destructive', onPress: () => {
            try { localData.removeItem(draftKey); onExit() } catch { setError(t('草稿删除失败，请重试。')) }
          } },
        ])}><Text style={ui.error}>{t('放弃训练')}</Text></Pressable>
    </ScrollView>
    <PlanFooter label={t('结束并保存')} error={error} onPress={finish} />
  </View>
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  header: { backgroundColor: '#fff', paddingHorizontal: 20, paddingBottom: 14, gap: 8 },
  progress: { flex: 1, fontSize: 25, color: '#121416', fontWeight: '800', fontVariant: ['tabular-nums'] },
  total: { color: '#898c8f', fontWeight: '500', fontSize: 14 },
  track: { borderRadius: 4, overflow: 'hidden', backgroundColor: '#f3f3f3' },
  fill: { height: 6, backgroundColor: '#00c7b5', borderRadius: 4 },
  saveDraft: { minHeight: 42, justifyContent: 'center' },
  rest: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#e2faf8', minHeight: 48,
    paddingHorizontal: 14, borderRadius: 12, justifyContent: 'space-between' },
  strong: { fontSize: 15, fontWeight: '700', color: '#008c83' },
  set: { gap: 6, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  setTitle: { fontSize: 14, fontWeight: '600', color: '#171a1c' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  field: { flex: 1, gap: 4 },
  fieldLabel: { textAlign: 'center', color: '#797c7d', fontSize: 13 },
  input: { height: 44, backgroundColor: '#f3f4f5', borderRadius: 10, paddingHorizontal: 4, textAlign: 'center',
    color: '#141517', fontWeight: '600', fontSize: 16, fontVariant: ['tabular-nums'] },
  note: { minHeight: 84, textAlignVertical: 'top' },
  button: { flexDirection: 'row', gap: 3, width: 73, minHeight: 44, justifyContent: 'center', alignItems: 'center',
    borderRadius: 10, backgroundColor: '#ffecee' },
  done: { backgroundColor: '#00beaa' },
  play: { width: 38, height: 38, backgroundColor: '#ffeff0', borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  white: { color: '#fff', fontSize: 14, fontWeight: '600' },
  side: { lineHeight: 44, color: '#666', fontWeight: '600' },
  add: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 42 },
  link: { fontSize: 14, fontWeight: '600', color: '#ef2637' },
})
