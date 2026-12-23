import { useEffect, useState } from 'react'
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { OrderBadge, PlanFooter, WeekDays } from './PlanUI'
import CalendarRange from 'lucide-react-native/icons/calendar-range'
import { MAX_WEEKS, programmeRoutineIds, programmesOf, programmeStatus } from '../src/openfit/upstream/frontend/src/lib/programmes.js'
import { modeOf } from '../src/openfit/upstream/frontend/src/lib/history.js'
import { REST } from '../src/openfit/upstream/frontend/src/lib/rotation.js'
import type { Schedule } from './planModel'
import {
  changeWeeks, createProgramme, editableProgramme, editLoop, editWeek, runProgramme, setLiftPct, writeProgramme,
  type Programme, type ProgrammeAction,
} from './planProgramme'

type Props = {
  state: Schedule
  update: (change: (state: Schedule) => Schedule) => void
  displayName: (id: string) => string
  onClose: () => void
}

function Action({ title, onPress, active, disabled }: {
  title: string; onPress: () => void; active?: boolean; disabled?: boolean
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, selected: active }}
    style={[styles.button, active && styles.active, disabled && styles.disabled]} disabled={disabled} onPress={onPress}>
    <Text style={active ? styles.white : styles.label}>{title}</Text>
  </Pressable>
}

export default function PlanProgrammes({ state, update, displayName, onClose }: Props) {
  const { t } = useTranslation()
  const [editor, setEditor] = useState<{ original?: Programme; plan: Programme }>()
  const [at, setAt] = useState(0)
  const [pct, setPct] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [lastLoop, setLastLoop] = useState<string[]>()
  const [insertAt, setInsertAt] = useState<number>()
  const status = programmeStatus(state)
  const routines = state.routines ?? []
  const list = programmesOf(state) as Programme[]

  function close() {
    setEditor(undefined)
    setError('')
    setPct({})
    setAt(0)
    setLastLoop(undefined)
    setInsertAt(undefined)
  }

  function back() {
    if (!editor) return onClose()
    if (JSON.stringify(editor.plan) === JSON.stringify(editor.original) && !Object.keys(pct).length) return close()
    Alert.alert('放弃本次编辑？', '未保存的多周计划设置将丢失。', [
      { text: '继续编辑', style: 'cancel' }, { text: '放弃', style: 'destructive', onPress: close },
    ])
  }

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
    return () => listener.remove()
  })

  function perform(task: () => void) {
    try { setError(''); task() }
    catch (reason) { setError(reason instanceof Error ? reason.message : '操作未完成，请重试。') }
  }

  function action(plan: Programme, command: ProgrammeAction, prompt?: string) {
    const apply = () => perform(() => update(before => runProgramme(before, plan.id, command)))
    if (!prompt) return apply()
    Alert.alert(plan.name, prompt, [{ text: '取消', style: 'cancel' },
      { text: '确定', style: command === 'delete' ? 'destructive' : 'default', onPress: apply }])
  }

  const warning = !!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>
  if (!editor) return <View style={ui.screen}>
    <DetailHeader title={t('多周计划')} onBack={onClose} />
    <ScrollView contentContainerStyle={ui.content}>
      <View style={styles.guide}>
        <CalendarRange size={28} color="#00b6aa" />
        <View style={styles.grow}>
          <Text style={ui.section}>{t('训练安排')}</Text>
          <Text style={ui.muted}>{t('使用已有训练模板安排每周训练，按周设置强度和减量周。开始后本周为第一周。')}</Text>
        </View>
      </View>
      {!routines.length && <Text style={styles.muted}>{t('请先在“我的计划”中创建训练模板。')}</Text>}
      {warning}
        {list.map(plan => {
          const running = status?.programme.id === plan.id
          const editable = editableProgramme(state, plan.id)
          return <View key={plan.id} style={styles.card}>
            <View style={ui.row}>
              <View style={styles.icon}><CalendarRange size={20} color="#00b6aa" /></View>
              <Text style={[ui.section, styles.grow]}>{plan.name}</Text>
            </View>
            <Text style={styles.muted}>{running
              ? (status.done ? '已完成' : '第 ' + status.week + ' / ' + status.weeks + ' 周' + (status.paused ? ' · 已暂停' : ' · 进行中'))
              : plan.weeks.length + ' 周'} · {plan.sequence ? '循环排程' : '每周排程'}</Text>
            {running && <View style={styles.track}><View style={[styles.fill, { width: `${status.week / status.weeks * 100}%` }]} /></View>}
            <View style={styles.row}>
              <Action title="编辑" disabled={!editable} onPress={() => { setError(''); setEditor({ plan, original: plan }) }} />
              {running ? <>
                {status.done ? <Action title="再练一轮" active onPress={() => action(plan, 'repeat')} /> :
                  <Action title={status.paused ? '继续' : '暂停'} active onPress={() => action(plan, status.paused ? 'resume' : 'pause')} />}
                <Action title="结束" onPress={() => action(plan, 'end', '结束并恢复启用之前的排程？')} />
              </> : <>
                <Action title="开始" active disabled={!editable}
                  onPress={() => action(plan, 'start', '将替换当前排程，结束后可恢复。已有多周计划会先结束。')} />
                <Action title="删除" disabled={!editable}
                  onPress={() => action(plan, 'delete', '仅删除本多周计划，保留训练模板和已完成记录。')} />
              </>}
            </View>
            {!editable && <Text style={styles.muted}>含未支持的设置，请在原设备编辑。</Text>}
          </View>
        })}
    </ScrollView>
    <PlanFooter label={t('新建多周计划')} disabled={!routines.length}
      onPress={() => { setError(''); setEditor({ plan: createProgramme(state) }) }} />
  </View>

  const { plan, original } = editor
  const running = status?.programme.id === plan.id
  const week = plan.weeks[at]
  const ids = programmeRoutineIds(state, plan)
  const lifts = [...new Set(routines.filter(r => ids.includes(r.id)).flatMap(r => r.ex.filter(item => modeOf(item) === 'reps').map(item => item.id)))]
  function change(next: Programme) {
    setEditor({ plan: next, original })
  }

  function schedule(id: string, day: number) {
    const days = { ...plan.days }
    const scheduled = days[day] ?? []
    days[day] = scheduled.includes(id) ? scheduled.filter(x => x !== id) : [...scheduled, id]
    change({ ...plan, days })
  }

  function switchSchedule(loop: boolean) {
    setInsertAt(undefined)
    if (loop) change({ ...plan, sequence: lastLoop ?? [] })
    else {
      setLastLoop(plan.sequence)
      change({ ...plan, sequence: undefined })
    }
  }

  function insert(id: string) {
    perform(() => {
      change(editLoop(plan, insertAt ?? plan.sequence?.length ?? 0, { kind: 'insert', id }))
      setInsertAt(undefined)
    })
  }

  // Keep incomplete decimal input until changing weeks or saving, then validate as a single edit.
  function applyWeek(fn: (updated: Programme) => void) {
    perform(() => {
      let next = plan
      for (const [id, value] of Object.entries(pct)) next = setLiftPct(next, at, id, value)
      fn(next)
      setPct({})
    })
  }

  function resize(count: number) {
    applyWeek(current => {
      change(changeWeeks(current, count))
      setAt(Math.min(at, count - 1))
    })
  }

  function save() {
    applyWeek(current => {
      update(before => writeProgramme(before, current, original))
      close()
    })
  }

  function confirmSave() {
    if (!original || !!original.sequence === !!plan.sequence) return save()
    Alert.alert('替换原排程？', '保存后将使用当前排程。原训练模板和已完成的训练记录会保留。', [
      { text: '取消', style: 'cancel' }, { text: '替换并保存', onPress: save },
    ])
  }

  return <View style={ui.screen}>
    <DetailHeader title={t(original ? '编辑多周计划' : '新建多周计划')} onBack={back} />
    <ScrollView key="edit" contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
      <View style={ui.card}>
        <Text style={ui.section}>{t('多周计划名称')}</Text>
        <TextInput accessibilityLabel={t('多周计划名称')} placeholder={t('多周计划名称')} value={plan.name} maxLength={80}
          style={ui.input} placeholderTextColor="#999" onChangeText={name => change({ ...plan, name })} />
      </View>
      <View style={ui.card}>
        <Text style={ui.section}>{t('训练安排')}</Text>
          {!running && <View style={styles.row}>
            <Action title="每周排程" active={!plan.sequence} onPress={() => { if (plan.sequence) switchSchedule(false) }} />
            <Action title="循环排程" active={!!plan.sequence} onPress={() => { if (!plan.sequence) switchSchedule(true) }} />
          </View>}
          {running ? <Text style={styles.muted}>
            结束本轮后可调整排程。
            {'\n'}{(plan.sequence ?? ids).map(id => id === REST ? '休息' : routines.find(r => r.id === id)?.name).filter(Boolean).join(' · ')}
          </Text> : plan.sequence ? <>
            <Text style={styles.muted}>同一训练可多次安排。休息日会推迟下一次训练。</Text>
            {plan.sequence.map((id, index) => <View key={index} style={styles.group}>
              <View style={ui.row}><OrderBadge index={index} /><Text style={[styles.label, styles.grow]}>{id === REST ? '休息日' : routines.find(r => r.id === id)?.name ?? t('已移除的训练模板')}</Text></View>
              <View style={styles.row}>
                {(['up', 'down', 'remove'] as const).map(kind =>
                  <Action key={kind} title={{ up: '上移', down: '下移', remove: '移除' }[kind]}
                    disabled={kind === 'up' ? index === 0 : kind === 'down' && index === plan.sequence!.length - 1}
                    onPress={() => { change(editLoop(plan, index, { kind })); setInsertAt(undefined) }} />)}
                <Action title="在此插入" active={insertAt === index}
                  onPress={() => setInsertAt(insertAt === index ? undefined : index)} />
              </View>
            </View>)}
            <Text style={styles.label}>{insertAt == null ? '追加到末尾' : '插入到第 ' + (insertAt + 1) + ' 项之前'}</Text>
            <View style={styles.row}>
              {routines.map(routine => <Action key={routine.id} title={'＋ ' + routine.name} onPress={() => insert(routine.id)} />)}
              <Action title="＋ 休息日" onPress={() => insert(REST)} />
              {insertAt != null && <Action title="取消插入" onPress={() => setInsertAt(undefined)} />}
            </View>
          </> : routines.map(item => <View style={styles.group} key={item.id}>
            <Text style={styles.label}>{item.name}</Text>
            <WeekDays checked={[0, 1, 2, 3, 4, 5, 6].filter(day => plan.days?.[day]?.includes(item.id))}
              onChange={day => schedule(item.id, day)} />
          </View>)}
      </View>
      <View style={ui.card}>
          <View style={styles.stepper}>
            <Action title="减一周" disabled={plan.weeks.length <= 1} onPress={() => resize(plan.weeks.length - 1)} />
            <Text style={styles.heading}>{plan.weeks.length} 周</Text>
            <Action title="加一周" disabled={plan.weeks.length >= MAX_WEEKS} onPress={() => resize(plan.weeks.length + 1)} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.options}>{plan.weeks.map((_, i) =>
            <Action key={i} active={at === i} title={'第 ' + (i + 1) + ' 周'} onPress={() => applyWeek(current => { change(current); setAt(i) })} />)}</ScrollView>
          <Action title={week.deload ? '✓ 减量周' : '设为减量周'} active={!!week.deload}
            onPress={() => change(editWeek(plan, at, { deload: !week.deload }))} />
          <Text style={ui.section}>{t('本周主观强度 RPE')}</Text>
          <View style={styles.row}>{[undefined, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10].map(rpe =>
            <Action key={rpe ?? 'off'} title={rpe == null ? '无' : String(rpe)} active={week.rpe === rpe}
              onPress={() => change(editWeek(plan, at, { rpe }))} />)}</View>
          {!!lifts.length && <Text style={styles.muted}>重量占估算最大重量的百分比（%1RM），留空沿用进阶规则。</Text>}
          {lifts.map(id => <View key={id} style={styles.row}>
            <Text style={[styles.label, styles.grow]}>{displayName(id)}</Text>
            <TextInput style={styles.input} accessibilityLabel={displayName(id) + ' 重量比例'} placeholder="30–110"
              value={pct[id] ?? String(week.t?.[id]?.pct ?? '')} keyboardType="decimal-pad" maxLength={5}
              onChangeText={value => setPct(old => ({ ...old, [id]: value }))} />
            <Text>%</Text>
          </View>)}
          {at > 0 && <Action title="沿用上周并提高 2.5 个百分点" onPress={() => { change(editWeek(plan, at, 'progress')); setPct({}) }} />}
        </View>
    </ScrollView>
    <PlanFooter label={t('保存多周计划')} error={error} onPress={confirmSave} />
  </View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  options: { flexDirection: 'row', gap: 8 },
  stepper: { flexDirection: 'row', gap: 18, alignItems: 'center', justifyContent: 'space-between' },
  group: { gap: 9, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  guide: { ...ui.card, flexDirection: 'row', alignItems: 'flex-start' },
  icon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#e2faf8' },
  grow: { flex: 1, gap: 5 },
  track: { height: 6, backgroundColor: '#f3f3f3', borderRadius: 4 },
  fill: { height: 6, backgroundColor: '#00bdb2', borderRadius: 4 },
  card: ui.card,
  heading: ui.section,
  label: { color: '#15181b', fontSize: 14, fontWeight: '500' },
  muted: ui.muted,
  error: ui.error,
  input: { ...ui.input, width: 86, textAlign: 'center' },
  button: { paddingHorizontal: 14, minHeight: 42, backgroundColor: '#f4f5f6', borderRadius: 11, justifyContent: 'center', alignItems: 'center', maxWidth: '100%' },
  active: { backgroundColor: '#ffebee' },
  disabled: { opacity: 0.42 },
  white: { fontWeight: '700', color: '#ed2537', fontSize: 14 },
})
