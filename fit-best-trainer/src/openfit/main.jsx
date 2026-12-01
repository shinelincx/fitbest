import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, CalendarDays, ChevronRight, ClipboardList, Play } from 'lucide-react'
import { getLangSetting } from '../i18n'
import TrainerNavigation from '../components/TrainerNavigation'
import NativeRuntime from '../platform/NativeRuntime'
import { initPwa } from '../platform/pwa'
import { adoptGuest, guestPreview, useStore } from './upstream/frontend/src/store/useStore.js'
import { useUI } from './upstream/frontend/src/store/useUI.js'
import { bindUI } from './upstream/frontend/src/components/ui.jsx'
import { useRoutineLinks } from './upstream/frontend/src/components/RoutineShare.jsx'
import ErrorBoundary from './upstream/frontend/src/components/ErrorBoundary.jsx'
import PageHeader from './upstream/frontend/src/components/PageHeader.jsx'
import Modals from './upstream/frontend/src/components/Modals.jsx'
import RestTimer from './upstream/frontend/src/components/RestTimer.jsx'
import TimerFlash from './upstream/frontend/src/components/TimerFlash.jsx'
import Toast from './upstream/frontend/src/components/Toast.jsx'
import Home from './upstream/frontend/src/views/Home.jsx'
import PlatformPlans from './PlatformPlans.jsx'
import { usePlatformCatalog } from './platformCatalog.js'
import Plan from './upstream/frontend/src/views/Plan.jsx'
import RoutineEdit from './upstream/frontend/src/views/RoutineEdit.jsx'
import Programmes, { ProgrammeEdit } from './upstream/frontend/src/views/Programmes.jsx'
import Workout from './upstream/frontend/src/views/Workout.jsx'
import Library from './upstream/frontend/src/views/Library.jsx'
import Muscles from './upstream/frontend/src/views/Muscles.jsx'
import Stats from './upstream/frontend/src/views/Stats.jsx'
import StructuralBalance from './upstream/frontend/src/views/StructuralBalance.jsx'
import History from './upstream/frontend/src/views/History.jsx'
import { barDefaultsSheet, dumbbellInventorySheet, equipmentProfileSheet, exitWorkoutEdit, plateInventorySheet, startFlow } from './upstream/frontend/src/sheets.jsx'
import { Button, Row, Section, SelectRow, Switch } from './upstream/frontend/src/components/ui.jsx'
import { setNav, notePath } from './upstream/frontend/src/lib/nav.js'
import { setLang, t, useLang } from './upstream/frontend/src/lib/i18n.js'
import { fmtDate, setWeightDecimals, todayISO } from './upstream/frontend/src/lib/format.js'
import { effectiveRoutineIds, effectiveRoutines } from './upstream/frontend/src/lib/history.js'
import { switchGym } from './upstream/frontend/src/lib/gym-inventory.js'
import { convertStateUnit } from './upstream/frontend/src/lib/units.js'
import { highestStamp } from './upstream/frontend/src/lib/sync-merge.js'
import { useWakeLock } from './upstream/frontend/src/lib/wakelock.js'
import { startMediaSync } from './upstream/frontend/src/lib/media-sync.js'
import { startMediaPrefetch } from './upstream/frontend/src/lib/media-prefetch.js'
import '../index.css'
import './upstream/frontend/src/index.css'
import './shell.css'

bindUI(useUI)
initPwa()

function TrainingSettings() {
  const state = useStore(store => store.S)
  const update = useStore(store => store.update)
  const profiles = state.equipProfiles || []
  return <>
    <PageHeader title={t("Settings")} back="/plan" backLabel={t("Plan")} />
    <Section title={t('Workout')}>
      <SelectRow title={t('Weight unit')} value={state.unit} options={['kg', 'lb'].map(unit => ({ value: unit, label: unit }))}
        onChange={unit => update(draft => Object.assign(draft, convertStateUnit(draft, unit), { unitSet: { at: Math.max(Date.now(), highestStamp(state) + 1), convert: true } }))} />
      <Row title={t('Keep screen awake')}><Switch checked={state.keepAwake !== false} onChange={value => update(draft => { draft.keepAwake = value })} /></Row>
    </Section>
    <Section title={t('Equipment')}>
      {profiles.length > 0 && <SelectRow title={t('Active gym')} value={state.activeEquipId || ''}
        options={profiles.map(profile => ({ value: profile.id, label: profile.name }))}
        onChange={id => update(draft => { switchGym(draft, id) })} />}
      {profiles.length > 0 && <Row title={t('Filter by equipment')}>
        <Switch checked={!!state.equipFilterOn} onChange={value => update(draft => { draft.equipFilterOn = value })} />
      </Row>}
      {profiles.map(profile => <Row key={profile.id} title={profile.name} accessory="chevron" onClick={() => equipmentProfileSheet(profile)} />)}
      <Row title={t('Add equipment profile')} accessory="chevron" onClick={() => equipmentProfileSheet(null)} />
      <Row title={t('Plates')} accessory="chevron" onClick={plateInventorySheet} />
      <Row title={t('Dumbbells')} accessory="chevron" onClick={dumbbellInventorySheet} />
      <Row title={t('Your bars')} accessory="chevron" onClick={barDefaultsSheet} />
    </Section>
    <Section title="Fitbest">
      <Button onClick={() => void useStore.getState().syncNow()}>{t('Sync now')}</Button>
      <a href="./index.html#/profile">{t('Profile')}</a>
    </Section>
  </>
}

function FitbestTraining() {
  const { t: fitbestText } = useTranslation()
  const platform = usePlatformCatalog()
  const navigate = useNavigate()
  const location = useLocation()
  const state = useStore(store => store.S)
  const ready = useStore(store => store.ready)
  const sync = useStore(store => store.sync)
  const localError = useStore(store => store.localError)
  const [preview, setPreview] = useState(null)
  const [saving, setSaving] = useState(false)
  const [adoptFailed, setAdoptFailed] = useState(false)
  const previousPath = useRef(location.pathname)
  const workout = location.pathname === '/workout'
  useLang()
  useRoutineLinks(ready)
  useWakeLock(!!state.active && !state.active.editingWorkoutId && state.keepAwake !== false)

  useLayoutEffect(() => {
    setNav(navigate)
    notePath(location.pathname, location.key)
    document.body.classList.toggle('no-tabbar', workout)
  }, [navigate, location.pathname, location.key, workout])
  useLayoutEffect(() => {
    document.getElementById('app')?.scrollTo({ top: 0 })
    window.scrollTo({ top: 0 })
  }, [location.pathname])
  useEffect(() => { setWeightDecimals(state.wdec) }, [state.wdec])
  useEffect(() => {
    const previous = previousPath.current
    previousPath.current = location.pathname
    if (previous !== '/workout' || workout || !useStore.getState().S.active?.editingWorkoutId) return
    const to = location.pathname + location.search
    navigate('/workout', { replace: true })
    exitWorkoutEdit(() => navigate(to, { replace: true }))
  }, [location.pathname, location.search, navigate, workout])
  useEffect(() => {
    if (ready) void guestPreview().then(setPreview).catch(() => {})
  }, [ready])

  async function review(accepted) {
    setSaving(true)
    setAdoptFailed(false)
    try {
      await adoptGuest(preview, accepted)
      setPreview(null)
    } catch {
      setAdoptFailed(true)
    } finally {
      setSaving(false)
    }
  }

  const library = location.pathname === '/library'
    || (location.pathname === '/muscles' && location.state?.from !== '/stats')
  const records = ['/history', '/stats', '/structural-balance'].includes(location.pathname)
    || (location.pathname === '/muscles' && location.state?.from === '/stats')
  const navSection = library ? 'profile' : records ? 'records' : 'plan'
  const today = todayISO()
  const routines = effectiveRoutines(state, today)
  const workoutName = state.active?.name || routines.map(routine => routine.name).join(' · ') || t('Freestyle')
  const startLabel = state.active ? t('Continue workout') : t('Start workout')
  function start() {
    if (!state.active && routines.some(routine => routine.ex.length)) {
      startFlow(effectiveRoutineIds(state, today))
    } else {
      navigate('/workout')
    }
  }
  return (
    <>
      <main id="app">
        <div className="page" data-path={location.pathname}>
          {location.pathname === '/library' && <a className="fitbest-training-back" href="./index.html#/profile">
            <ArrowLeft size={18} aria-hidden="true" /> {fitbestText('我的')}
          </a>}
          {!workout && location.pathname !== '/plan' && state.active && <div className="fitbest-training-resume">
            <span>{state.active.name}</span>
            <button className="fitbest-training-button" type="button" onClick={start}>{startLabel}</button>
          </div>}
          {localError && <p className="fitbest-training-notice" role="alert">{t('Could not save on this device.')}</p>}
          {['auth', 'error', 'offline'].includes(sync.status) && <p className="fitbest-training-notice" role="status">
            {sync.auth ? '重新登录 Fitbest 后同步。' : sync.offline ? '已保存在本机，联网后同步。' : sync.lastError}{' '}
            <button type="button" onClick={() => void useStore.getState().syncNow()}>{t('Sync now')}</button>
          </p>}
          {preview && !workout && <section className="fitbest-training-notice" aria-label="游客训练数据">
            <strong>将此设备的游客数据并入 Fitbest 账号？</strong>
            <div>{preview.counts.routines || 0} 个训练模板 · {preview.counts.workouts || 0} 次训练 · {preview.counts.customEx || 0} 个自定义动作</div>
            {preview.counts.setup > 0 && <div>另有 {preview.counts.setup} 项排程或训练设置</div>}
            {preview.state.active && <div>含本机进行中的训练</div>}
            <button type="button" disabled={saving} onClick={() => void review(true)}>并入账号</button>{' '}
            <button type="button" disabled={saving} onClick={() => void review(false)}>保留在游客空间</button>
            {adoptFailed && <p role="alert">合并失败，游客数据已保留。</p>}
          </section>}
          {ready && <ErrorBoundary key={location.pathname}>
            <Routes>
              <Route path="/home" element={<Home />} />
              <Route path="/plan" element={<Plan
                officialLink={<Link className="fitbest-plan-programmes fitbest-official-link" to="/plan/official">
                  <ClipboardList size={18} aria-hidden="true" /><span>{fitbestText("官方训练计划")}</span><ChevronRight size={16} aria-hidden="true" />
                </Link>}
                workoutCard={<section className="fitbest-plan-today" aria-labelledby="fitbest-plan-today">
                  <div className="fitbest-plan-today-meta">
                    <h2 id="fitbest-plan-today"><CalendarDays size={18} aria-hidden="true" />{t('Today')}</h2>
                    <span>{fmtDate(today, true)}</span>
                  </div>
                  <p className="fitbest-plan-workout-name">{workoutName}</p>
                  <button className="fitbest-training-button" type="button" onClick={start}>
                    <Play size={18} aria-hidden="true" />{startLabel}
                  </button>
                </section>}
              />} />
              <Route path="/plan/official" element={<PlatformPlans plans={platform.plans} />} />
              <Route path="/plan/official/:id" element={<PlatformPlans plans={platform.plans} detail />} />
              <Route path="/plan/r/:id" element={<RoutineEdit />} />
              <Route path="/plan/programmes" element={<Programmes />} />
              <Route path="/plan/prog/:id" element={<ProgrammeEdit />} />
              <Route path="/library" element={<Library />} />
              <Route path="/muscles" element={<Muscles />} />
              <Route path="/workout" element={<Workout />} />
              <Route path="/history" element={<History />} />
              <Route path="/stats" element={<Stats />} />
              <Route path="/structural-balance" element={<StructuralBalance />} />
              <Route path="/settings/*" element={<TrainingSettings />} />
              <Route path="*" element={<Navigate to="/plan" replace />} />
            </Routes>
          </ErrorBoundary>}
          {!workout && <footer className="fitbest-training-source">
            <a href="https://github.com/shinelincx/fitbest/tree/main/fit-best-trainer/src/openfit">{t('Source code')}</a>
            {' · '}<a href="./openfit-license.txt">AGPL v3</a>
            {' · '}<a href="./openfit-notice.txt">OpenGym / Gym visual</a>
          </footer>}
        </div>
      </main>
      {!workout && <TrainerNavigation openFitSection={navSection} />}
      <RestTimer />
      <Modals />
      <Toast />
      <TimerFlash />
    </>
  )
}

const setting = getLangSetting()
const language = setting === 'system' ? navigator.language.toLowerCase() : setting
const locale = language.startsWith('zh') ? /(?:-tw|-hk|-hant)/i.test(language) ? 'zh-TW' : 'zh' : language.split('-')[0]
await Promise.all([setLang(locale, true), useStore.getState().boot()])
document.documentElement.classList.toggle('hd', import.meta.env.VITE_BUILD === 'hd')
createRoot(document.getElementById('root')).render(<HashRouter><NativeRuntime /><FitbestTraining /></HashRouter>)
startMediaSync(useStore)
startMediaPrefetch(useStore)
