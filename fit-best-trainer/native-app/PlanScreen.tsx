import { randomUUID } from 'expo-crypto'
import { useMemo, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import BookOpen from 'lucide-react-native/icons/book-open'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { ApiError, getAccessUserId, request } from '../src/api/client'
import { EXDB } from '../src/openfit/upstream/frontend/src/lib/exercises-data.js'
import { isCloudAuthed, currentUserId } from '../src/utils/auth'
import { loadJSON } from '../src/utils/storage'
import { localData } from '../src/platform/localData'
import { useCloudQuery } from './useCloudQuery'
import PlanWorkout from './PlanWorkout'
import { stampChange } from '../src/openfit/upstream/frontend/src/lib/sync-merge.js'
import PlanEditor from './PlanEditor'

type Exercise = { id: string; n: string; bp?: string; eq?: string }
export type Target = { id: string; sets: number; reps?: number; kg?: number; seconds?: number; sec?: number; weight?: number; mode?: string; min?: number; speed?: number }
type Plan = { name: string; description?: string; blocks: { name: string; days: number[]; exercises: Target[] }[] }
export type Routine = { id: string; name: string; ex: Target[] }
type Schedule = { routines?: Routine[]; week?: Record<string, string[]>; unit?: 'kg' | 'lb'; [key: string]: unknown }
type CloudPlan = { rev: number; state?: Schedule }
type Catalog = { plans: { id: string; data: Plan }[]; exercises: { id: string; data: { name: string } }[] }
type CompletedPlan = {
  id: string; name?: string; d?: string; start?: number; end?: number
  entries: { id: string; sets?: { w?: number; r?: number; sec?: number; min?: number; speed?: number }[] }[]
}

const exercises: Exercise[] = EXDB
const names = new Map(exercises.map(exercise => [exercise.id, exercise.n]))
const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export default function PlanScreen({ initialView = 'plan', onLogin }: { initialView?: 'plan' | 'library'; onLogin: () => void }) {
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const storageKey = 'fitbest:openfit:' + (currentUserId() ?? 'guest')
  const [local, setLocal] = useState(() => loadJSON<CloudPlan>(storageKey, { rev: 0, state: {} }))
  const [view, setView] = useState<'plan' | 'official' | 'library' | 'history'>(initialView)
  const [completed, setCompleted] = useState<CompletedPlan>()
  const [selected, setSelected] = useState<Plan>()
  const [routine, setRoutine] = useState<Routine>()
  const [editing, setEditing] = useState<{ routine: Routine; days: number[] }>()
  const [training, setTraining] = useState(false)
  const [day, setDay] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(60)
  const [exercise, setExercise] = useState<Exercise>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const cloudPlan = useCloudQuery<CloudPlan>('/training-plan', userId)
  const [catalog, setCatalog] = useState<Catalog>()
  const [loadingCatalog, setLoadingCatalog] = useState(false)

  async function loadCatalog() {
    if (loadingCatalog) return
    setLoadingCatalog(true)
    setError('')
    try {
      const result = await request<Catalog>('/training-content', { noRefresh: true })
      if (!Array.isArray(result.plans) || !Array.isArray(result.exercises)) throw new Error('训练内容格式无效。')
      setCatalog(result)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '训练内容加载失败')
    } finally {
      setLoadingCatalog(false)
    }
  }

  function switchView(target: typeof view) {
    setError('')
    setNotice('')
    setSelected(undefined)
    setRoutine(undefined)
    setExercise(undefined)
    setCompleted(undefined)
    setView(target)
    if (target === 'official' && !catalog) void loadCatalog()
  }

  async function addPlan(plan: Plan) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const current = userId ? await request<CloudPlan>('/training-plan', { userId }) : local
      const state = current.state ?? {}
      const week = { ...state.week }
      const routines = plan.blocks.map(block => {
        const id = randomUUID()
        for (const day of block.days) week[day] = [...(week[day] ?? []), id]
        return {
          id, name: block.name, ex: block.exercises.map(item => ({
            id: item.id, sets: item.sets, weight: state.unit === 'lb' ? Math.round((item.kg ?? 0) * 22.046226) / 10 : item.kg,
            ...(item.seconds ? { mode: 'time', sec: item.seconds } : { mode: 'reps', reps: item.reps }),
          })),
        }
      })
      const next = { ...state, routines: [...(state.routines ?? []), ...routines], week }
      if (userId) {
        await request('/training-plan', { method: 'PUT', body: { baseRev: current.rev, state: next }, userId })
        cloudPlan.refresh()
      } else {
        const document = { state: next, rev: local.rev, dirty: true, id: randomUUID(), savedAt: Date.now() }
        localData.setItem(storageKey, JSON.stringify(document))
        setLocal(document)
      }
      setNotice('已添加到我的计划')
      setSelected(undefined)
      setView('plan')
    } catch (reason) {
      setError(reason instanceof ApiError && reason.code === 409 ? '计划已在其他设备更新，请重新加载后再试。'
        : reason instanceof Error ? reason.message : '保存计划失败')
    } finally {
      setBusy(false)
    }
  }

  const state = userId ? cloudPlan.data?.state : local.state
  const completedPlans = Array.isArray(state?.workouts)
    ? (state.workouts as CompletedPlan[]).filter(item => item?.id && Array.isArray(item.entries))
      .sort((a, b) => (b.d ?? '').localeCompare(a.d ?? '') || (b.start ?? 0) - (a.start ?? 0))
    : []
  const dayRoutines = day === null ? state?.routines : state?.routines?.filter(item => state.week?.[day]?.includes(item.id))
  function editRoutine(item: Routine) {
    setEditing({ routine: item, days: assignedDays(state, item.id) })
  }

  async function saveRoutine(updated: Routine, days: number[], original: NonNullable<typeof editing>) {
    const current = userId ? await request<CloudPlan>('/training-plan', { userId }) : local
    const before = current.state ?? {}
    const existing = before.routines?.find(item => item.id === original.routine.id)
    if (existing && (JSON.stringify(existing) !== JSON.stringify(original.routine) ||
      assignedDays(before, existing.id).join() !== original.days.join())) {
      cloudPlan.refresh()
      throw new Error('这个计划已在其他设备修改，请返回后重新加载。')
    }
    if (!existing && routine?.id === original.routine.id) throw new Error('这个计划已在其他设备删除，请返回后重新加载。')
    const week = { ...before.week }
    weekdays.forEach((_, index) => {
      const assigned = ([] as string[]).concat(week[index] ?? [])
      if (days.includes(index)) week[index] = assigned.includes(updated.id) ? assigned : [...assigned, updated.id]
      else if (assigned.includes(updated.id)) {
        const remaining = assigned.filter(id => id !== updated.id)
        if (remaining.length) week[index] = remaining
        else delete week[index]
      }
    })
    const routines = existing ? before.routines?.map(item => item.id === updated.id ? updated : item)
      : [...(before.routines ?? []), updated]
    await saveDocument(current, { ...before, routines, week })
    setEditing(undefined)
    setRoutine(updated)
    setNotice('计划已保存')
  }

  async function saveDocument(current: CloudPlan, after: Schedule) {
    const next = { ...after, _ts: stampChange(current.state ?? {}, after, Date.now()) }
    if (userId) {
      await request('/training-plan', { method: 'PUT', body: { baseRev: current.rev, state: next }, userId })
      cloudPlan.refresh()
    } else {
      const document = { ...current, state: next, dirty: true, id: randomUUID(), savedAt: Date.now() }
      localData.setItem(storageKey, JSON.stringify(document))
      setLocal(document)
    }
  }

  async function saveWorkout(workout: { id: string }) {
    const current = userId ? await request<CloudPlan>('/training-plan', { userId }) : local
    const before = current.state ?? {}
    const history = Array.isArray(before.workouts) ? before.workouts : []
    if (!history.some(item => item?.id === workout.id)) {
      await saveDocument(current, { ...before, workouts: [workout, ...history] })
    }
    setTraining(false)
    setView('history')
    setNotice('训练已保存')
  }
  const matching = useMemo(() => {
    const query = search.trim().toLowerCase()
    return query ? exercises.filter(item => `${item.n} ${item.eq ?? ''} ${item.bp ?? ''}`.toLowerCase().includes(query)) : exercises
  }, [search])
  const displayName = (id: string) => catalog?.exercises.find(item => item.id === id)?.data.name ?? names.get(id) ?? id

  if (editing) return <PlanEditor routine={editing.routine} exercises={exercises} weekdays={weekdays} displayName={displayName}
    initialDays={editing.days}
    onCancel={() => setEditing(undefined)} onSave={(updated, days) => saveRoutine(updated, days, editing)} />

  if (training && routine) return <PlanWorkout routine={routine} state={state ?? {}} displayName={displayName}
    draftKey={`${storageKey}:session:${routine.id}`} onExit={() => setTraining(false)} onSave={saveWorkout} />

  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled"
    refreshControl={<RefreshControl refreshing={view === 'official' ? loadingCatalog : cloudPlan.loading}
      onRefresh={view === 'official' ? () => void loadCatalog() : cloudPlan.refresh} />}>
    <Text accessibilityRole="header" style={styles.title}>{view === 'official' ? '官方训练计划' : view === 'library' ? '动作库' : view === 'history' ? '计划训练记录' : '计划'}</Text>
    <View style={[styles.row, styles.wrap]}>
      {([['plan','我的计划'],['official','官方训练计划'],['library','动作库'],['history','训练记录']] as const).map(([key,label]) =>
        <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: view === key }} disabled={busy}
          onPress={() => switchView(key)} style={[styles.button, view === key && styles.selected]}>
          <Text style={view === key ? styles.white : styles.name}>{label}</Text>
        </Pressable>)}
    </View>
    {!!(error || ((view === 'plan' || view === 'history') && cloudPlan.error)) &&
      <Text style={styles.error} accessibilityLiveRegion="polite">{error || cloudPlan.error}</Text>}
    {!!notice && <Text style={styles.muted} accessibilityLiveRegion="polite">{notice}</Text>}
    {view === 'plan' && <>
      {!userId && <View style={styles.card}>
        <Text style={styles.muted}>登录后可查看云端计划。</Text>
        <Pressable accessibilityRole="button" onPress={onLogin} style={styles.button}><Text>去登录</Text></Pressable>
      </View>}
      {routine ? <View style={styles.card}>
        <Pressable accessibilityRole="button" onPress={() => setRoutine(undefined)} style={styles.button}><Text>‹ 返回计划</Text></Pressable>
        <Text style={styles.name}>{routine.name}</Text>
        <Pressable accessibilityRole="button" onPress={() => editRoutine(routine)} style={styles.button}><Text>编辑计划</Text></Pressable>
        {routine.ex.map((item,index) => <Text key={index}>{displayName(item.id)} · {item.sets} × {item.sec ? `${item.sec}s` : item.reps}</Text>)}
        <Pressable accessibilityRole="button" disabled={!routine.ex.length}
          onPress={() => { setNotice(''); setTraining(true) }} style={[styles.button, styles.selected]}>
          <Text style={styles.white}>开始训练</Text>
        </Pressable>
      </View> : <>
        <Pressable accessibilityRole="button" disabled={cloudPlan.loading} style={styles.button}
          onPress={() => editRoutine({ id: randomUUID(), name: '', ex: [] })}><Text>新建计划</Text></Pressable>
        <View style={[styles.row, styles.wrap]}>
          {[null, 1, 2, 3, 4, 5, 6, 0].map(value => <Pressable key={value ?? 'all'} accessibilityRole="tab"
            accessibilityState={{ selected: day === value }} onPress={() => setDay(value)}
            style={[styles.button, day === value && styles.selected]}>
            <Text style={day === value ? styles.white : styles.name}>{value === null ? '全部' : weekdays[value]}</Text>
          </Pressable>)}
        </View>
        {dayRoutines?.map(item => <Pressable key={item.id} style={[styles.card, styles.row]} accessibilityRole="button" onPress={() => setRoutine(item)}>
          <CalendarDays size={18} color="#b74122" /><Text style={[styles.name, styles.grow]}>{item.name}</Text><ChevronRight size={16} color="#6b7280" />
        </Pressable>)}
        {(!dayRoutines?.length && !cloudPlan.loading) && <Text style={styles.muted}>{day === null ? '暂无计划' : '当天未安排训练'}</Text>}
      </>}
    </>}
    {view === 'official' && (selected ? <View style={styles.card}>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => setSelected(undefined)} style={styles.button}><Text>‹ 返回官方计划</Text></Pressable>
      <Text style={styles.name}>{selected.name}</Text>
      {selected.description && <Text style={styles.muted}>{selected.description}</Text>}
      {selected.blocks.map((block,index) => <View key={index} style={styles.card}>
        <Text style={styles.name}>{block.name}</Text>
        {block.exercises.map((item,order) => <Text key={order}>{displayName(item.id)} · {item.sets} × {item.seconds ? `${item.seconds}s` : item.reps}</Text>)}
      </View>)}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void addPlan(selected)} style={[styles.button, styles.selected]}>
        <Text style={styles.white}>添加到我的计划</Text>
      </Pressable>
    </View> : <>
      {catalog?.plans.filter(item => typeof item.data?.name === 'string' && Array.isArray(item.data.blocks)).map(item =>
        <Pressable key={item.id} accessibilityRole="button" style={styles.card} onPress={() => setSelected(item.data)}>
          <Text style={styles.name}>{item.data.name}　›</Text>{item.data.description && <Text style={styles.muted}>{item.data.description}</Text>}
        </Pressable>)}
      {catalog?.plans.length === 0 && <Text style={styles.muted}>暂无官方训练计划</Text>}
    </>)}
    {view === 'history' && (completed ? <View style={styles.card}>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => setCompleted(undefined)}><Text>‹ 返回训练记录</Text></Pressable>
      <Text style={styles.name}>{completed.name || '训练记录'}</Text>
      <Text style={styles.muted}>{completed.d}</Text>
      {completed.entries.map((entry, index) => <View key={index} style={styles.card}>
        <Text style={styles.name}>{displayName(entry.id)}</Text>
        {entry.sets?.map((set, order) => <Text key={order}>
          第 {order + 1} 组 · {set.min != null ? `${set.min} 分钟`
            : set.sec != null ? `${set.sec} 秒` : `${set.w ?? 0} ${state?.unit ?? 'kg'} × ${set.r ?? 0}`}
        </Text>)}
      </View>)}
    </View> : <>
      {completedPlans.map(item => <Pressable accessibilityRole="button" key={item.id}
        onPress={() => setCompleted(item)} style={[styles.card, styles.row]}>
        <View style={styles.grow}><Text style={styles.name}>{item.name || '训练记录'}</Text><Text style={styles.muted}>{item.d}</Text></View>
        <ChevronRight size={16} color="#6b7280" />
      </Pressable>)}
      {!completedPlans.length && !cloudPlan.loading && !cloudPlan.error && <Text style={styles.muted}>暂无训练记录</Text>}
    </>)}
    {view === 'library' && (exercise ? <View style={styles.card}>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => setExercise(undefined)}><Text>‹ 返回动作库</Text></Pressable>
      <Text style={styles.name}>{exercise.n}</Text><Text style={styles.muted}>{exercise.bp} · {exercise.eq}</Text>
    </View> : <>
      <TextInput accessibilityLabel="搜索动作" placeholder="搜索动作" value={search} onChangeText={value => { setSearch(value); setLimit(60) }} style={styles.input} />
      {matching.slice(0, limit).map(item => <Pressable accessibilityRole="button" style={[styles.card, styles.row]} key={item.id}
        onPress={() => setExercise(item)}>
        <BookOpen size={18} color="#b74122" /><Text style={[styles.name, styles.grow]}>{item.n}</Text><ChevronRight size={16} color="#6b7280" />
      </Pressable>)}
      {!matching.length && <Text style={styles.muted}>未找到匹配动作</Text>}
      {matching.length > limit && <Pressable accessibilityRole="button" style={styles.button}
        onPress={() => setLimit(value => value + 60)}><Text>加载更多</Text></Pressable>}
    </>)}
  </ScrollView>
}

function assignedDays(state: Schedule | undefined, id: string) {
  return weekdays.flatMap((_, index) => ([] as string[]).concat(state?.week?.[index] ?? []).includes(id) ? [index] : [])
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  title: { color: '#0e0f11', fontSize: 24, fontWeight: '700' },
  name: { color: '#0e0f11', fontWeight: '600' },
  muted: { color: '#6b7280' },
  error: { color: '#b42318' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexWrap: 'wrap' },
  grow: { flex: 1 },
  card: { backgroundColor: '#fff', padding: 12, borderRadius: 12, gap: 8 },
  button: { minHeight: 44, justifyContent: 'center', backgroundColor: '#eef0f3', borderRadius: 8, paddingHorizontal: 10 },
  selected: { backgroundColor: '#0e0f11' },
  white: { color: '#fff', fontWeight: '700' },
  input: { minHeight: 44, borderRadius: 8, padding: 10, backgroundColor: '#fff' },
})
