import { randomUUID } from 'expo-crypto'
import * as DocumentPicker from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Alert, BackHandler, Pressable, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native'
import Plus from 'lucide-react-native/icons/plus'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Dumbbell from 'lucide-react-native/icons/dumbbell'
import FileUp from 'lucide-react-native/icons/file-up'
import FileDown from 'lucide-react-native/icons/file-down'
import CalendarRange from 'lucide-react-native/icons/calendar-range'
import Star from 'lucide-react-native/icons/star'
import Pencil from 'lucide-react-native/icons/pencil'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { ExerciseList, ExerciseSearch, OrderBadge, PlanCover, PlanFooter } from './PlanUI'
import { exerciseCaption } from './planExerciseLabels'
import { PlanImportSheet } from './PlanImportSheet'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { request } from '../src/api/client'
import { allExercises, registerCustom, registerPlatformExercises } from '../src/openfit/upstream/frontend/src/lib/exercises.js'
import { buildPlanBundle } from '../src/openfit/upstream/frontend/src/lib/plan-bundle.js'
import { exLine, pickedExerciseConfig, setsDoneActive } from '../src/openfit/upstream/frontend/src/lib/history.js'
import zh from '../src/openfit/upstream/frontend/src/exercise-names/zh.js'
import { isCloudAuthed } from '../src/utils/auth'
import { loadJSON } from '../src/utils/storage'
import { localData } from '../src/platform/localData'
import { planOwner, usePlanDocument } from './usePlanDocument'
import { assignedDays, importPlan, isDraft, logWorkout, mergeGuestPlan, readPlanBundle, removeRoutine, replaceRoutine, weekdays,
  type Exercise, type PlanDocument, type PlanView, type Routine, type Schedule, type Session, type Target, type Workout } from './planModel'
import PlanWorkout from './PlanWorkout'
import PlanEditor from './PlanEditor'
import { PlanHistory, PlanHistoryItem } from './PlanHistory'
import PlanMedia from './PlanMedia'
import PlanProgrammes from './PlanProgrammes'
import PlanLanding, { PlanChoices, PlanOverview, PlanSummary } from './PlanLanding'

type Plan = { name: string; description?: string; blocks: { name: string; days: number[]; exercises: (Target & { seconds?: number; kg?: number })[] }[] }
type Catalog = { plans: { id: string; data: Plan }[]; exercises: { id: string; data: { name: string }; active: boolean }[] }
type ViewName = PlanView | 'landing' | 'choices' | 'overview'
type Props = {
  initialView?: PlanView | 'create' | 'overview'
  onLogin: () => void
  onClose: () => void
  onProfile: () => void
  onBusyChange?: (value: boolean) => void
}
const catalogKey = 'fitbest:platform-training-content:v1'

const newRoutine = (): Routine => ({ id: randomUUID(), name: '', ex: [] })

export default function PlanScreen(props: Props) {
  const owner = planOwner()
  return <OwnedPlan key={owner} owner={owner} {...props} />
}

function OwnedPlan({ owner, initialView = 'plan', onLogin, onClose, onProfile, onBusyChange }: Props & { owner: string }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const { top } = useSafeAreaInsets()
  const { state, update, refresh, error: syncError, pending, loading, storageKey } = usePlanDocument(owner)
  const unit = state.unit ?? 'kg'
  const root: ViewName = initialView === 'plan' ? 'landing'
    : initialView === 'create' ? 'plan' : initialView
  const [view, setView] = useState<ViewName>(root)
  const [parents, setParents] = useState<ViewName[]>([])
  const [importing, setImporting] = useState<ReturnType<typeof readPlanBundle>>()
  const [completedId, setCompletedId] = useState<string>()
  const completed = state.workouts?.find(workout => workout.id === completedId)
  const [selected, setSelected] = useState<Plan>()
  const [routine, setRoutine] = useState<Routine>()
  const [editing, setEditing] = useState<{ routine: Routine; days: number[]; unit: typeof unit; direct?: boolean; startPicking?: boolean } | undefined>(
    () => initialView === 'create' ? { routine: newRoutine(), days: [], unit, direct: true } : undefined)
  const [training, setTraining] = useState(false)
  const [programmes, setProgrammes] = useState(false)
  const [day, setDay] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(60)
  const [exercise, setExercise] = useState<Exercise>()
  const [favorites, setFavorites] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [catalog, setCatalog] = useState(() => loadJSON<Catalog | undefined>(catalogKey, undefined))
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [exercises, setExercises] = useState<Exercise[]>(() => allExercises(state))
  const [guest, setGuest] = useState(() => {
    if (!isCloudAuthed()) return
    const pending = loadJSON<PlanDocument | undefined>('fitbest:openfit:guest', undefined)
    if (pending?.state && pending.id && pending.id !== loadJSON(storageKey + ':guest-reviewed', null)) return pending
  })
  const [customName, setCustomName] = useState<string>()
  const [equipment, setEquipment] = useState('')
  const inProgress = !!editing || training || programmes
  const hideTabs = inProgress || !!selected || (view !== 'landing' && view !== 'choices')

  useEffect(() => {
    registerPlatformExercises(catalog?.exercises ?? [])
    registerCustom(state.customEx ?? [])
    const frame = requestAnimationFrame(() => setExercises(allExercises({ customEx: state.customEx, exMerged: state.exMerged })))
    return () => { cancelAnimationFrame(frame); registerCustom([]) }
  }, [catalog, state.customEx, state.exMerged])

  useEffect(() => {
    onBusyChange?.(hideTabs)
    return () => onBusyChange?.(false)
  }, [hideTabs, onBusyChange])

  function back() {
    if (busy) return
    if (customName !== undefined) setCustomName(undefined)
    else if (selected || routine || exercise || completed) switchView(view)
    else if (parents.length) {
      switchView(parents[parents.length - 1])
      setParents(items => items.slice(0, -1))
    } else if (view !== root) switchView(root)
    else onClose()
  }

  function openChild(target: ViewName) {
    setParents(items => [...items, view])
    switchView(target)
  }

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true)
    setError('')
    try {
      const result = await request<Catalog>('/training-content', { noRefresh: true })
      if (!Array.isArray(result.plans) || !Array.isArray(result.exercises)) throw new Error('训练内容格式无效。')
      setCatalog(result)
      localData.setItem(catalogKey, JSON.stringify(result))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '训练内容加载失败')
    } finally {
      setLoadingCatalog(false)
    }
  }, [])

  useEffect(() => {
    const frame = requestAnimationFrame(() => { void loadCatalog() })
    return () => cancelAnimationFrame(frame)
  }, [loadCatalog])

  function switchView(target: ViewName) {
    setError('')
    setNotice('')
    setSelected(undefined)
    setRoutine(undefined)
    setExercise(undefined)
    setCompletedId(undefined)
    setCustomName(undefined)
    setView(target)
    if (target === 'official' && !catalog) void loadCatalog()
  }

  useEffect(() => {
    if (inProgress) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
    return () => subscription.remove()
  })

  async function perform(action: () => void | Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await action() }
    catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败，请重试。') }
    finally { setBusy(false) }
  }

  function addPlan(plan: Plan) {
    return perform(() => {
      update(before => plan.blocks.reduce<Schedule>((schedule, block) => {
        const ex = block.exercises.map(item => ({
          id: item.id, sets: item.sets, weight: schedule.unit === 'lb' ? Math.round((item.kg ?? 0) * 22.046226) / 10 : item.kg,
          ...(item.seconds ? { mode: 'time', sec: item.seconds } : { mode: 'reps', reps: item.reps }),
        }))
        return replaceRoutine(schedule, { id: randomUUID(), name: block.name, ex }, block.days)
      }, before))
      switchView('plan')
      setNotice('已添加到我的计划')
    })
  }

  async function exportFile() {
    if (!(await Sharing.isAvailableAsync())) throw new Error('此设备暂不支持文件分享。')
    if (planOwner() !== owner) return
    const data = buildPlanBundle(state, 'FitBest 训练计划')
    const file = new File(Paths.cache, 'fitbest-plan-' + randomUUID() + '.json')
    try {
      file.write(JSON.stringify(data))
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: '导出训练计划' })
    } finally {
      if (file.exists) file.delete()
    }
  }

  async function importFile() {
    const chosen = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain'], copyToCacheDirectory: true })
    if (chosen.canceled || planOwner() !== owner) return
    const file = new File(chosen.assets[0].uri)
    if ((chosen.assets[0].size ?? file.size) > 20 * 1024 * 1024) throw new Error('计划文件过大。')
    const bundle = readPlanBundle(await file.text(), unit)
    if (planOwner() === owner) setImporting(bundle)
  }

  function applyImport(schedule: boolean) {
    if (!importing || busy || planOwner() !== owner) return
    const bundle = importing
    setImporting(undefined)
    void perform(() => {
      update(before => importPlan(before, bundle, schedule))
      setNotice(t('已导入 {{count}} 个计划', { count: bundle.routineCount }))
    })
  }

  const completedPlans = Array.isArray(state.workouts)
    ? state.workouts.filter(item => item?.id && Array.isArray(item.entries))
      .sort((a, b) => (b.d ?? '').localeCompare(a.d ?? '') || (b.start ?? 0) - (a.start ?? 0))
    : []
  const dayRoutines = day === null ? state.routines : state.routines?.filter(item => assignedDays(state, item.id).includes(day))
  const draftKey = useCallback((id: string) => storageKey + ':session:' + id, [storageKey])
  const drafts = useMemo(() => {
    const list = new Map<string, Session>()
    const items = training && routine ? [routine] : state.routines ?? []
    for (const item of items) {
      const draft = loadJSON<Session | null>(draftKey(item.id), null)
      if (isDraft(draft, item.id) && !state.workouts?.some(workout => workout.id === draft.id)) list.set(item.id, draft)
    }
    return list
  }, [draftKey, state.routines, state.workouts, training, routine])

  function editRoutine(item: Routine, startPicking = false) {
    setEditing({ routine: item, days: assignedDays(state, item.id), unit, startPicking })
  }

  function saveRoutine(updated: Routine, days: number[], original: NonNullable<typeof editing>) {
    update(before => {
      const existing = before.routines?.find(item => item.id === original.routine.id)
      if ((before.unit ?? 'kg') !== original.unit || (existing && (JSON.stringify(existing) !== JSON.stringify(original.routine) ||
        assignedDays(before, existing.id).join() !== original.days.join()))) {
        throw new Error('这个计划或计量单位已在其他设备修改，请返回后重新加载。')
      }
      if (!existing && routine?.id === original.routine.id) throw new Error('这个计划已在其他设备删除，请返回后重新加载。')
      return replaceRoutine(before, updated, days)
    })
    setEditing(undefined)
    switchView('plan')
    setRoutine(updated)
    setNotice('计划已保存')
  }

  function leaveWorkout() {
    setTraining(false)
  }

  function saveWorkout(workout: Workout, originalUnit: Schedule['unit']) {
    update(before => logWorkout(before, workout, originalUnit))
    leaveWorkout()
    switchView('history')
    setCompletedId(workout.id)
    setNotice('训练已保存')
  }

  function reviewGuest(accept: boolean) {
    if (!guest?.state || !isCloudAuthed() || owner !== planOwner()) return
    const snapshot = guest.state
    void perform(() => {
      if (accept) update(before => mergeGuestPlan(before, snapshot))
      localData.setItem(storageKey + ':guest-reviewed', JSON.stringify(guest.id))
      setGuest(undefined)
      if (accept) setNotice('已合并游客计划和训练记录')
    })
  }

  function addCustom() {
    const n = customName?.trim()
    if (!n) return
    void perform(() => {
      const item = { id: randomUUID(), custom: true, n, bp: '', eq: equipment.trim() }
      update(before => ({ ...before, customEx: [...(before.customEx ?? []), item] }))
      setCustomName(undefined)
      setEquipment('')
      setExercise(item)
    })
  }

  const names = useMemo(() => new Map(exercises.map(item => [item.id, item.platformName || (item.custom ? item.n : zh[item.id]) || item.n])), [exercises])
  const displayName = (id: string) => names.get(id) ?? zh[id] ?? id
  const matching = useMemo(() => {
    const query = search.trim().toLowerCase()
    const ids = new Set(state.favEx)
    return exercises.filter(item => (!favorites || ids.has(item.id)) &&
      (!query || [names.get(item.id), item.n, item.eq, item.bp, item.tg].join(' ').toLowerCase().includes(query)
        || (language.startsWith('zh') && exerciseCaption(item, language).includes(query))))
  }, [search, names, exercises, state.favEx, favorites, language])
  const favorite = !!exercise && state.favEx?.includes(exercise.id)

  if (programmes) return <PlanProgrammes state={state} update={update} displayName={displayName}
    onClose={() => setProgrammes(false)} />

  if (editing) return <PlanEditor routine={editing.routine} exercises={exercises} displayName={displayName}
    unit={editing.unit} initialDays={editing.days} startPicking={editing.startPicking}
    onCancel={editing.direct ? onClose : () => setEditing(undefined)} onSave={(updated, days) => saveRoutine(updated, days, editing)} />

  if (training && routine) return <PlanWorkout routine={routine} state={state} displayName={displayName}
    draft={drafts.get(routine.id)} draftKey={draftKey(routine.id)} onExit={leaveWorkout} onSave={saveWorkout} />

  if (view === 'landing') return <PlanLanding state={state} drafts={drafts} loading={loading} syncError={syncError} pending={pending}
    onProfile={onProfile} onRefresh={refresh} onOverview={() => switchView('overview')} onCreate={() => switchView('choices')}
    onOfficial={() => switchView('official')} onProgramme={() => setProgrammes(true)}
    onRoutine={item => { switchView('plan'); setRoutine(item) }} />

  const plans = catalog?.plans.filter(item => typeof item.data?.name === 'string' && Array.isArray(item.data.blocks)) ?? []
  if (view === 'choices' && !selected) return <PlanChoices onBack={back} onProfile={onProfile}
    templates={plans.map(({ id, data }) => ({
      id, title: data.name, caption: t('{{count}} 个计划', { count: data.blocks.length }), open: () => setSelected(data),
    }))}
    onCreate={() => editRoutine(newRoutine())} onOfficial={() => openChild('official')}
    onProgramme={() => setProgrammes(true)} onImport={() => { openChild('plan'); void perform(importFile) }} />

  const isCustom = view === 'library' && customName !== undefined
  const detail = !!(selected || routine || exercise || completed || isCustom)
  const title = isCustom ? '自定义动作' : exercise ? '动作详情' : completed ? '训练详情'
    : selected || routine ? '计划详情' : view === 'official' ? '官方训练计划'
    : view === 'library' ? '动作库' : view === 'history' ? '计划训练记录' : '我的计划'
  const tools = [
    { title: '多周计划', icon: CalendarRange, color: '#00b7aa', onPress: () => setProgrammes(true) },
    { title: '新建计划', icon: Plus, color: '#fb2637', onPress: () => editRoutine(newRoutine()) },
    { title: '导入计划', icon: FileDown, color: '#448dfc', onPress: () => void perform(importFile) },
    ...(state.routines?.length ? [{ title: '导出计划', icon: FileUp, color: '#8873fd', onPress: () => void perform(exportFile) }] : []),
  ]

  const overview = view === 'overview' && !detail
  const hero = !!(selected || routine || overview)
  const right = exercise ? <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: !!favorite }}
    accessibilityLabel={t(favorite ? '取消收藏' : '收藏动作')} disabled={busy} style={styles.icon}
    onPress={() => void perform(() => update(before => {
      const favEx = new Set(before.favEx)
      if (favEx.has(exercise.id)) favEx.delete(exercise.id)
      else favEx.add(exercise.id)
      return { ...before, favEx: [...favEx] }
    }))}>
    <Star size={23} color={favorite ? '#ffae00' : '#16181a'} fill={favorite ? '#ffae00' : 'none'} />
  </Pressable> : view === 'library' && !isCustom ? <Pressable accessibilityRole="button" accessibilityLabel={t('自定义动作')}
    style={styles.icon} onPress={() => { setCustomName(''); setEquipment('') }}>
    <Plus size={24} color="#16181a" />
  </Pressable> : undefined

  return <View style={[ui.screen, hero && { marginTop: -top }]}>
    {hero ? <StatusBar barStyle="light-content"/> : <DetailHeader title={t(title)} onBack={back} right={right} disabled={busy} />}
    {!detail && !overview && <View accessibilityRole="tablist" style={styles.tabs}>
      {([['plan', '我的计划'], ['official', '官方训练计划'], ['library', '动作库'], ['history', '训练记录']] as const).map(([key, label]) =>
        <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: view === key }} disabled={busy}
          onPress={() => switchView(key)} style={[styles.tab, key === 'official' && styles.wider]}>
          <Text style={[styles.tabText, view === key && styles.active]} adjustsFontSizeToFit numberOfLines={1}>{t(label)}</Text>
          {view === key && <View style={styles.underline} />}
        </Pressable>)}
    </View>}
    {view === 'library' && !detail && <View style={styles.search}>
      <View style={styles.grow}><ExerciseSearch value={search} onChange={value => { setSearch(value); setLimit(60) }} /></View>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: favorites }}
        onPress={() => { setFavorites(v => !v); setLimit(60) }} style={styles.filter}>
        <Star size={16} color={favorites ? '#ffae00' : '#838585'} fill={favorites ? '#ffae00' : 'none'} />
        <Text style={styles.caption}>{t('只看收藏')}</Text>
      </Pressable>
    </View>}
    <ScrollView key={selected ? 'official-detail' : routine?.id ?? completed?.id ?? exercise?.id ?? (isCustom ? 'custom' : view)}
      contentContainerStyle={[ui.content, hero && styles.overview]} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={view === 'official' ? loadingCatalog : loading}
        onRefresh={view === 'official' ? () => void loadCatalog() : refresh} />}>
      {overview && <PlanOverview state={state} workouts={completedPlans} drafts={drafts} loading={loading} onRoutine={setRoutine}
        onCompleted={setCompletedId} onHistory={() => openChild('history')} onManage={() => openChild('plan')}
        onCreate={() => openChild('choices')} />}
      {selected && <PlanCover expanded title={selected.name} index={Math.max(0, plans.findIndex(item => item.data === selected))} />}
      {routine && <PlanCover expanded title={routine.name} caption={assignedDays(state, routine.id).map(i => t(weekdays[i])).join(' · ') || t('我的计划')} />}
      {!!(error || ((view === 'plan' || view === 'history' || view === 'overview') && syncError)) &&
        <Text style={ui.error} accessibilityLiveRegion="polite">{error || syncError}</Text>}
      {pending && <Text style={ui.muted}>{t('已存本机，等待同步。可下拉重试。')}</Text>}
      {!!notice && <Text style={ui.muted} accessibilityLiveRegion="polite">{notice}</Text>}
      {view === 'plan' && !routine && <>
        <PlanSummary workouts={completedPlans} routines={state.routines} onHistory={() => switchView('history')} />
        {guest?.state && isCloudAuthed() && <View style={ui.card}>
          <Text style={ui.section}>{t('将本机游客数据并入当前账号？')}</Text>
          <Text style={ui.muted}>{guest.state.routines?.length ?? 0} 个计划 · {guest.state.workouts?.length ?? 0} 条记录 · {guest.state.customEx?.length ?? 0} 个自定义动作</Text>
          <Text style={ui.muted}>{t('游客原数据和进行中的训练将留在本机。')}</Text>
          <View style={ui.row}>
            <Pressable style={[ui.secondary, styles.grow]} disabled={busy} accessibilityRole="button" onPress={() => reviewGuest(false)}>
              <Text style={ui.secondaryText}>{t('不合并')}</Text>
            </Pressable>
            <Pressable style={[ui.primary, styles.grow, (loading || busy || !!syncError) && styles.disabled]} disabled={loading || busy || !!syncError}
              accessibilityRole="button" onPress={() => reviewGuest(true)}><Text style={ui.primaryText}>{t('确认合并')}</Text></Pressable>
          </View>
        </View>}
        <View style={styles.tools}>
          {tools.map(({ icon: Icon, color, onPress, title }) => <Pressable key={title} accessibilityRole="button"
            style={styles.tool} disabled={busy} onPress={onPress}>
            <View style={[styles.toolIcon, { backgroundColor: color }]}><Icon size={19} color="#fff" /></View>
            <Text style={styles.caption}>{t(title)}</Text>
          </Pressable>)}
        </View>
        {!isCloudAuthed() && <Pressable accessibilityRole="button" onPress={onLogin} style={styles.login}>
          <Text style={[ui.muted, styles.grow]}>{t('登录后可查看云端计划。')}</Text>
          <Text style={styles.link}>{t('去登录')}</Text>
          <ChevronRight size={16} color="#fb2637" />
        </Pressable>}
        <View style={styles.days} accessibilityRole="tablist">
          {[null, 1, 2, 3, 4, 5, 6, 0].map(value => <Pressable key={value ?? 'all'} accessibilityRole="tab"
            accessibilityState={{ selected: day === value }} onPress={() => setDay(value)} style={styles.day}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.dayText, day === value && styles.active]}>
              {t(value === null ? '全部' : weekdays[value])}
            </Text>
            {day === value && <View style={styles.underline} />}
          </Pressable>)}
        </View>
        {dayRoutines?.map(item => <Pressable key={item.id} style={styles.listItem} accessibilityRole="button" onPress={() => setRoutine(item)}>
          <CalendarDays size={24} color="#00beb5" />
          <View style={styles.grow}>
            <Text style={ui.section}>{item.name}</Text>
            <Text style={ui.muted}>{[t('{{count}} 个动作', { count: item.ex.length }),
              assignedDays(state, item.id).map(index => t(weekdays[index])).join(' '), drafts.has(item.id) && t('可续练')].filter(Boolean).join(' · ')}</Text>
          </View>
          <ChevronRight size={18} color="#aaa" />
        </Pressable>)}
        {(!dayRoutines?.length && !loading) && <Text style={styles.empty}>{t(day === null ? '暂无计划' : '当天未安排训练')}</Text>}
      </>}
      {routine && <>
        {drafts.has(routine.id) && <Text style={ui.muted}>
          {t('本次训练已完成 {{count}} 组，修改计划从下次训练起生效。', { count: setsDoneActive(drafts.get(routine.id)) })}
        </Text>}
        <View style={ui.card}>
          <Text style={ui.section}>{t('训练安排')}</Text>
          {!routine.ex.length && <View style={styles.noExercises}>
            <View style={styles.emptyIcon}><Dumbbell color="#fb2637" size={34} strokeWidth={1.6} /></View>
            <Text style={ui.muted}>{t('选择动作和训练日')}</Text>
          </View>}
          {routine.ex.map((item, index) => <View key={index} style={styles.exercise}>
            <OrderBadge index={index} />
            <View style={styles.grow}>
              <Text style={styles.name}>{displayName(item.id)}</Text>
              <Text style={ui.muted}>{exLine(item, unit)}{item.sg ? ' · ' + t('超级组') : ''}</Text>
            </View>
          </View>)}
        </View>
        {!drafts.has(routine.id) && <Pressable accessibilityRole="button" style={ui.secondary} disabled={busy}
          onPress={() => Alert.alert(t('删除计划？'), t('将取消此计划的训练日，保留已完成的训练记录。'), [
            { text: t('取消'), style: 'cancel' }, { text: t('删除'), style: 'destructive', onPress: () => void perform(() => {
              update(before => removeRoutine(before, routine.id))
              switchView('plan')
            }) },
          ])}><Text style={ui.muted}>{t('删除计划')}</Text></Pressable>}
      </>}
      {(view === 'official' || selected) && (selected ? <>
        <View style={styles.description}>
          <View style={styles.info}><CalendarDays size={18} color="#161819" />
            <Text style={styles.name}>{t('{{count}} 个计划', { count: selected.blocks.length })}</Text></View>
          <View style={styles.info}><Dumbbell size={18} color="#161819" />
            <Text style={styles.name}>{t('{{count}} 个动作', { count: selected.blocks.reduce((count, block) => count + block.exercises.length, 0) })}</Text></View>
          {!!selected.description && <Text style={styles.intro}>{selected.description}</Text>}
        </View>
        {selected.blocks.map((block, index) => <View key={index} style={ui.card}>
          <Text style={ui.section}>{block.name}</Text>
          {!!block.days.length && <Text style={ui.muted}>{block.days.map(day => t(weekdays[day])).join(' · ')}</Text>}
          {block.exercises.map((item, order) => <View key={order} style={styles.exercise}>
            <OrderBadge index={order} />
            <Text style={[styles.name, styles.grow]}>{displayName(item.id)}</Text>
            <Text style={styles.detail}>{item.sets} × {item.seconds ? item.seconds + 's' : item.reps}{item.kg ? ' · ' + item.kg + ' kg' : ''}</Text>
          </View>)}
        </View>)}
      </> : <>
        {plans.map((item, index) => <Pressable key={item.id} accessibilityRole="button" onPress={() => setSelected(item.data)}>
          <PlanCover title={item.data.name} caption={item.data.description || t('{{count}} 个计划', { count: item.data.blocks.length })} index={index} />
        </Pressable>)}
        {!loadingCatalog && !plans.length && !error && <View style={styles.emptyCatalog}>
          <View style={styles.emptyIcon}><CalendarDays color="#fb2637" size={36} strokeWidth={1.7} /></View>
          <Text style={ui.muted}>{t('暂无官方训练计划')}</Text>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => editRoutine(newRoutine())}
            style={[ui.primary, styles.createPlan, busy && styles.disabled]}>
            <Plus size={19} color="#fff" />
            <Text style={ui.primaryText}>{t('新建计划')}</Text>
          </Pressable>
        </View>}
      </>)}
      {(view === 'history' || completed) && (completed ? <PlanHistory workout={completed} state={state} displayName={displayName} /> : <>
        {completedPlans.map(item => <PlanHistoryItem key={item.id} state={state} workout={item} onOpen={() => setCompletedId(item.id)} />)}
        {!completedPlans.length && !loading && !syncError && <Text style={styles.empty}>{t('暂无训练记录')}</Text>}
      </>)}
      {view === 'library' && (exercise ? <>
        <PlanMedia id={exercise.id} name={displayName(exercise.id)} state={state} />
        <View style={ui.card}>
          <Text style={styles.exerciseName}>{displayName(exercise.id)}</Text>
          {[exercise.bp, exercise.eq, exercise.tg].some(Boolean) && <Text style={ui.muted}>
            {exerciseCaption(exercise, language, 'detail')}
          </Text>}
          {!!(exercise.platformDescription || exercise.desc) && <Text style={styles.body}>{exercise.platformDescription || exercise.desc}</Text>}
        </View>
      </> : isCustom ? <View style={ui.card}>
        <Text style={ui.section}>{t('动作名称')}</Text>
        <TextInput style={ui.input} accessibilityLabel={t('动作名称')} maxLength={80} placeholder={t('动作名称')}
          placeholderTextColor="#999" value={customName} onChangeText={setCustomName} />
        <Text style={ui.section}>{t('器械')}</Text>
        <TextInput style={ui.input} accessibilityLabel={t('器械')} maxLength={60} placeholder={t('器械（可选）')}
          placeholderTextColor="#999" value={equipment} onChangeText={setEquipment} />
      </View> : <ExerciseList items={matching} displayName={displayName} limit={limit} onPick={setExercise}
        onMore={() => setLimit(value => value + 60)} />)}
    </ScrollView>
    {hero && <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} disabled={busy}
      onPress={back} style={[styles.overlayAction, { top: top + 12, left: 15 }]}>
      <ArrowLeft size={25} color="#fff" strokeWidth={2.3} />
    </Pressable>}
    {routine && <Pressable accessibilityRole="button" accessibilityLabel={t('编辑计划')} disabled={busy}
      onPress={() => editRoutine(routine)} style={[styles.overlayAction, { top: top + 12, right: 15 }]}>
      <Pencil size={20} color="#fff" />
    </Pressable>}
    {selected && <PlanFooter label={t('添加到我的计划')} disabled={busy} onPress={() => void addPlan(selected)} />}
    {routine && (routine.ex.length
      ? <PlanFooter label={t(drafts.has(routine.id) ? '继续训练' : '开始训练')} disabled={busy}
          onPress={() => { setNotice(''); setTraining(true) }} />
      : <PlanFooter label={t('添加动作')} disabled={busy} onPress={() => editRoutine(routine, true)} />)}
    {exercise && <PlanFooter label={t('用此动作新建计划')} disabled={busy} onPress={() => {
      const item = { id: exercise.id, ...pickedExerciseConfig(exercise.id) }
      editRoutine({ ...newRoutine(), ex: [item] })
    }} />}
    {isCustom && <PlanFooter label={t('保存动作')} disabled={!customName?.trim() || busy} onPress={addCustom} />}
    {importing && <PlanImportSheet bundle={importing} busy={busy} onApply={applyImport} onClose={() => { if (!busy) setImporting(undefined) }} />}
  </View>
}

const styles = StyleSheet.create({
  overview: { paddingTop: 0 },
  noExercises: { alignItems: 'center', gap: 13, paddingVertical: 16 },
  overlayAction: { position: 'absolute', backgroundColor: '#34343c88', width: 42, height: 42, borderRadius: 21,
    alignItems: 'center', justifyContent: 'center' },
  description: { paddingHorizontal: 6, paddingTop: 17, paddingBottom: 8, gap: 17 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 15 },
  intro: { color: '#838487', fontSize: 14, lineHeight: 22 },
  icon: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  tabs: { backgroundColor: '#fff', flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, minHeight: 47 },
  wider: { flex: 1.3 },
  tabText: { color: '#8e9193', fontSize: 14, fontWeight: '600' },
  active: { color: '#141719', fontWeight: '800' },
  underline: { position: 'absolute', bottom: 0, height: 3, borderRadius: 3, width: 28, backgroundColor: '#141719' },
  grow: { flex: 1, gap: 4 },
  tools: { flexDirection: 'row', paddingVertical: 15, backgroundColor: '#fff', borderRadius: 14 },
  tool: { flex: 1, gap: 8, alignItems: 'center' },
  toolIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  caption: { color: '#222', fontSize: 13, fontWeight: '500', textAlign: 'center' },
  login: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 15, paddingVertical: 13, backgroundColor: '#fff', borderRadius: 13 },
  link: { color: '#f52b3e', fontSize: 14, fontWeight: '600' },
  days: { flexDirection: 'row', marginHorizontal: -4 },
  day: { flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 2 },
  dayText: { fontSize: 13, color: '#898c8e' },
  listItem: { backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', gap: 13, borderRadius: 13, padding: 16, minHeight: 76 },
  empty: { color: '#999', paddingVertical: 24, textAlign: 'center', fontSize: 14 },
  emptyCatalog: { ...ui.card, paddingVertical: 44, gap: 16, alignItems: 'center' },
  emptyIcon: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff0f2' },
  createPlan: { marginTop: 6, gap: 6, flexDirection: 'row', minWidth: 172, minHeight: 48 },
  disabled: { backgroundColor: '#d9dfe5' },
  name: { color: '#161819', fontSize: 15, fontWeight: '600' },
  exercise: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, borderColor: '#eee', borderTopWidth: StyleSheet.hairlineWidth },
  exerciseName: { color: '#161819', fontSize: 19, fontWeight: '700' },
  body: { color: '#3a3b3c', fontSize: 15, lineHeight: 24 },
  detail: { color: '#6f7275', fontSize: 14, maxWidth: '44%', textAlign: 'right' },
  search: { paddingHorizontal: 15, paddingTop: 14, gap: 12, flexDirection: 'row', alignItems: 'center' },
  filter: { minHeight: 44, gap: 5, flexDirection: 'row', alignItems: 'center' },
})
