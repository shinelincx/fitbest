import { paletteFor, PaletteContext } from './appTheme'
import { registerRootComponent } from 'expo'
import { readDisplay } from './displayPrefs'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, BackHandler, Dimensions, KeyboardAvoidingView, Platform, Pressable, StatusBar, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import LaunchScreen from './LaunchScreen'
import { TabIcon, type QuickMode } from './SportIcons'
import { isSportMachine } from './showMachines'
import DeviceHub from './DeviceHub'
import Challenges from './Challenges'
import Health from './Health'
import PowerSetup from './PowerSetup'
import GoalSetup from './GoalSetup'
import CustomIntervals from './CustomIntervals'
import Explore from './Explore'
import CourseList from './CourseList'
import { request } from '../src/api/client'
import { isCloudAuthed } from '../src/utils/auth'
import { checkDictionary } from './sportType'
import { INTERVAL_PRESETS } from '../src/utils/trainingGoals'
import type { CatalogKind } from './exploreCatalog'
import type { MachineSession, MachineType } from '../src/types'
import type { TrainingSettings } from './useMachineWorkout'
import { useTranslation } from 'react-i18next'
import { refreshSystemLanguage } from '../src/i18n'
import Account from './Account'
import Equipment from './Equipment'
import Home from './Home'
import CyclingPlans from './CyclingPlans'
import Profile from './Profile'
import ProfileScanner from './ProfileScanner'
import DailyGoals from './DailyGoals'
import Records from './Records'
import MachineResult from './MachineResult'
import WorkoutFontProvider from './WorkoutFontProvider'
import Security from './Security'
import DataManagement from './DataManagement'
import Identities from './Identities'
import Settings from './Settings'
import { AutomaticUpdate } from './UpdatePrompt'
import { authenticatedOwner, initializeSession } from './session'
import { subscribeToSessionCleared } from '../src/api/clientPlatform.native'
import { DeviceProvider } from '../src/context/DeviceContext'
import { useRootOrientation } from './useWorkoutOrientation'
import { isPhoneScreen } from './workoutOrientation'

const tabs = [
  { key: 'home', label: '运动' },
  { key: 'plan', label: '计划' },
  { key: 'challenge', label: '挑战' },
  { key: 'health', label: '健康' },
] as const

type Tab = typeof tabs[number]['key']
// Keep the native route list explicit. A visual placeholder must never lead to a different service.
type Screen = Tab | 'profile' | 'scan' | 'deleteAccount' | 'backup' | 'loginMethods' | 'settings' | 'goals' | 'records'
  | 'devices' | 'heart' | 'target' | 'power' | 'custom' | 'explore' | 'myPlans' | 'report'

function MemberApp({ launching, expired, onLogout }: {
  launching: boolean; expired: boolean; onLogout: () => void
}) {
  const { t } = useTranslation()
  const [dark, setDark] = useState(() => readDisplay().dark)
  const [stack, setStack] = useState<Screen[]>(['home'])
  const [home, setHome] = useState<{ visit: number; machine?: MachineType }>({ visit: 0 })
  const [watch, setWatch] = useState(false)
  const [inlineWorkout, setInlineWorkout] = useState<{ machine: MachineType; settings?: TrainingSettings }>()
  const [workoutMachine, setWorkoutMachine] = useState<MachineType>('spin')
  const [explore, setExplore] = useState<{ machine: MachineType; kind: CatalogKind }>()
  useEffect(() => {
    if (!isCloudAuthed()) return
    void request<Parameters<typeof checkDictionary>[0]>('/sessions/sport-types').then(data => {
      if (!checkDictionary(data) && __DEV__) console.warn('Unsupported sport dictionary')
    }).catch(() => { /* Local v1 codes remain available offline. */ })
  }, [])
  const [recordId, setRecordId] = useState<string>()
  const [report, setReport] = useState<{ session: MachineSession; settings?: TrainingSettings }>()
  const profileScroll = useRef(0)
  const screen = stack.at(-1) ?? 'home'
  const handleBack = useRef<() => boolean>(() => false)

  function navigate(next: Screen, initialRecord?: string) {
    if (next === 'records' || screen === 'records') setRecordId(initialRecord)
    setStack(current => current.at(-1) === next ? current : [...current, next])
  }

  function back() {
    if (screen === 'report') setReport(undefined)
    setStack(current => current.length > 1 ? current.slice(0, -1) : ['home'])
  }

  function chooseMode(machine: MachineType, mode: QuickMode) {
    if (mode === 'quick') {
      setInlineWorkout({ machine })
      return
    }
    setWorkoutMachine(machine)
    navigate(mode)
  }

  // Keep only a running machine's finish controls until its record is safe.
  useLayoutEffect(() => {
    if (expired && !inlineWorkout) onLogout()
  }, [expired, inlineWorkout, onLogout])

  useLayoutEffect(() => {
    handleBack.current = () => {
      if (expired || inlineWorkout || watch) return true
      if (screen === 'home') return false
      back()
      return true
    }
  })
  // Register once, before each page registers its own (higher-priority) handler.
  useLayoutEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => handleBack.current())
    return () => subscription.remove()
  }, [])

  const content = (() => {
    switch (screen) {
      case 'home': return <Home key={home.visit} navigate={navigate} onMode={chooseMode}
        activeMachine={home.machine} onMachine={machine => setHome(previous => ({ ...previous, machine }))}
        onExplore={(machine, kind) => { setExplore({ machine, kind }); navigate('explore') }} onWatch={() => setWatch(true)} />
      case 'explore': {
        if (!explore) return null
        const { machine, kind } = explore
        const start = (content: Pick<TrainingSettings, 'course' | 'scenicUrl' | 'scenicSegments'>, duration?: number) =>
          setInlineWorkout({ machine, settings: { mode: duration ? 'time' : 'free', interval: INTERVAL_PRESETS[0], seconds: duration || 0, distance: 0, ...content } })
        return kind === 'interval' || kind === 'program'
          ? <CourseList key={machine + kind} machine={machine} kind={kind} onClose={back} onWatch={() => setWatch(true)} onStart={course => start({ course })}/>
          : <Explore machine={machine} kind={kind} onClose={back} onWatch={() => setWatch(true)} onStart={(scenicUrl, duration, scenicSegments) => start({ scenicUrl, scenicSegments }, duration)}/>
      }
      case 'heart': return <DeviceHub heartOnly onClose={back} />
      case 'devices': return <DeviceHub onClose={back} onOpen={device => {
        if (isSportMachine(device.type)) setInlineWorkout({ machine: device.type })
      }} />
      case 'power': return <PowerSetup machine={workoutMachine} onClose={back}
        onStart={settings => setInlineWorkout({ machine: workoutMachine, settings })} />
      case 'target': return <GoalSetup machine={workoutMachine} onClose={back} onWatch={() => setWatch(true)}
        onStart={settings => setInlineWorkout({ machine: workoutMachine, settings })} />
      case 'custom': return <CustomIntervals machine={workoutMachine} onClose={back}
        onStart={settings => setInlineWorkout({ machine: workoutMachine, settings })} />
      case 'challenge': return <Challenges navigate={navigate} />
      case 'health': return <Health navigate={navigate} />
      case 'profile': return <Profile onClose={back} navigate={navigate} readScrollTop={() => profileScroll.current}
        onScrollTop={offset => { profileScroll.current = offset }} />
      case 'scan': return <ProfileScanner onClose={back} onLogin={onLogout} onConnected={machine => {
        back()
        setInlineWorkout({ machine })
      }} />
      case 'backup': return <DataManagement onClose={back} />
      case 'loginMethods': return <Identities onClose={back} onLogin={onLogout} />
      case 'deleteAccount': return <Security deletion onClose={back} onLogin={onLogout} onLogout={onLogout} onData={() => navigate('backup')} onIdentities={() => navigate('loginMethods')}/>
      case 'settings': return <Settings heartPickerOpen={watch} onTheme={() => setDark(readDisplay().dark)} onDelete={() => navigate('deleteAccount')} onHeart={() => setWatch(true)} onClose={back} onLogout={onLogout} />
      case 'goals': return <DailyGoals onClose={back} />
      case 'plan': return <CyclingPlans onProfile={() => navigate('profile')} />
      case 'myPlans': return <CyclingPlans onProfile={back} onClose={back} />
      case 'records': return <Records initialId={recordId} onClose={back} />
      case 'report': return report && <MachineResult {...report} onBack={back}
        onRecords={id => navigate('records', id)} />
    }
  })()

  const palette = paletteFor(dark)
  const whiteTop = !['plan', 'home', 'health', 'challenge', 'profile', 'devices', 'records', 'goals'].includes(screen)
  // The Android notch can still be reported on the side after a landscape workout.
  // Use the window for rotation, but the physical screen to exclude split-screen tablets.
  const { width, height } = useWindowDimensions()
  const portraitPhone = Platform.OS === 'android' && width <= height && isPhoneScreen(Dimensions.get('screen'), false)
  const fullScreen = screen === 'explore' || screen === 'scan'
  return <PaletteContext.Provider value={palette}>
  <SafeAreaView edges={fullScreen ? ['left', 'right'] : portraitPhone ? ['top', 'bottom'] : undefined}
    style={[styles.app, whiteTop && styles.white, dark && { backgroundColor: palette.page }]} accessibilityElementsHidden={launching}
    importantForAccessibility={launching ? 'no-hide-descendants' : 'auto'} pointerEvents={launching ? 'none' : 'auto'}>
    <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
    {!expired && <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {content}
    </KeyboardAvoidingView>}
    {!expired && <AutomaticUpdate idle={!launching && screen === 'home' && !watch && !inlineWorkout} />}
    {!expired && tabs.some(tab => tab.key === screen) && <View accessibilityRole="tablist" style={[styles.navigation, { backgroundColor: palette.card }]}>
      {tabs.map(({ key, label }) => {
        const active = key === screen
        return <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: active }}
          onPress={() => { if (!active) { setRecordId(undefined); setStack(key === 'home' ? ['home'] : ['home', key]) } }}
          style={styles.tab}>
          <TabIcon name={key} active={active} />
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.label, active && styles.selected, { color: active ? palette.text : palette.muted }]}>{t(label)}</Text>
        </Pressable>
      })}
    </View>}
    {inlineWorkout && <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Equipment quickStart preset={inlineWorkout} sessionExpired={expired} onClose={() => setInlineWorkout(undefined)}
        onFinished={saved => {
          // A quick start leaves Home mounted behind the console. Reopen at the mode buttons.
          setHome(previous => ({ visit: previous.visit + 1, machine: inlineWorkout.machine }))
          setWatch(false)
          setInlineWorkout(undefined)
          // A saved session is already available offline, even before the history request completes.
          setReport(saved ? { session: saved, settings: inlineWorkout.settings } : undefined)
          setStack(saved ? ['home', 'report'] : ['home'])
        }}/>
    </View>}
    {!expired && watch && <SafeAreaView style={[StyleSheet.absoluteFill, { backgroundColor: palette.page }]} accessibilityViewIsModal>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <DeviceHub heartOnly onClose={() => setWatch(false)} />
    </SafeAreaView>}
  </SafeAreaView>
  </PaletteContext.Provider>
}

type SessionRoute = 'starting' | 'failed' | 'login' | 'recover' | { owner: string; expired: boolean }

export function Root() {
  useRootOrientation()
  const { t } = useTranslation()
  const [route, setRoute] = useState<SessionRoute>('starting')
  const [launching, setLaunching] = useState(true)
  const finishLaunch = useCallback(() => setLaunching(false), [])
  const showLogin = useCallback(() => setRoute('login'), [])
  const enter = useCallback(() => {
    const owner = authenticatedOwner()
    setRoute(owner ? { owner, expired: false } : 'login')
  }, [])
  useLayoutEffect(() => {
    const unsubscribe = subscribeToSessionCleared(() => {
      setRoute(current => typeof current === 'object' ? { ...current, expired: true } : 'login')
    })
    const foreground = AppState.addEventListener('change', state => {
      if (state !== 'active') return
      void refreshSystemLanguage().catch(() => { /* Keep the last working language until the next foreground. */ })
      const owner = authenticatedOwner()
      setRoute(current => {
        if (typeof current === 'object' && current.owner !== owner) return { ...current, expired: true }
        if (current === 'recover' && !owner) return 'login'
        return current
      })
    })
    return () => { unsubscribe(); foreground.remove() }
  }, [])
  useEffect(() => {
    if (route !== 'starting') return
    let mounted = true
    void initializeSession().then(user => {
      if (!mounted) return
      if (user) enter()
      else showLogin()
    }, () => { if (mounted) setRoute('failed') })
    return () => { mounted = false }
  }, [route, enter, showLogin])
  useLayoutEffect(() => {
    if (route !== 'recover') return
    const back = BackHandler.addEventListener('hardwareBackPress', () => { enter(); return true })
    return () => back.remove()
  }, [route, enter])

  return <SafeAreaProvider>
    {typeof route === 'object' ? <DeviceProvider key={route.owner} disconnectOnUnmount>
      <WorkoutFontProvider>
        <MemberApp launching={launching} expired={route.expired} onLogout={showLogin}/>
      </WorkoutFontProvider>
    </DeviceProvider> : !launching && (route === 'login' || route === 'recover' ?
      <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {route === 'recover' ? <SafeAreaView style={[styles.body, styles.white]}>
          <Security recovery onClose={enter} onLogin={showLogin}/>
        </SafeAreaView> : <Account onSignedIn={enter} onRecover={() => setRoute(authenticatedOwner() ? 'recover' : 'login')}/>}
      </KeyboardAvoidingView> : <SafeAreaView style={styles.loading}>
        {route === 'starting' ? <ActivityIndicator accessibilityLabel="正在恢复登录" color="#ff2436" /> : <>
          <Text>暂时无法恢复登录资料，请检查网络后重试。</Text>
          <Pressable accessibilityRole="button" style={styles.notice} onPress={() => setRoute('starting')}>
            <Text style={styles.activeLabel}>重新连接</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.notice} onPress={showLogin}>
            <Text style={styles.activeLabel}>{t('去登录')}</Text>
          </Pressable>
        </>}
      </SafeAreaView>)}
    {launching && <LaunchScreen onFinish={finishLaunch} />}
  </SafeAreaProvider>
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#f8f8f8' },
  white: { backgroundColor: 'white' },
  body: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 22, gap: 16, backgroundColor: '#fff' },
  notice: { minHeight: 46, paddingHorizontal: 18, backgroundColor: '#fcefe9', alignItems: 'center', justifyContent: 'center' },
  navigation: { flexDirection: 'row' },
  tab: { flex: 1, minHeight: 60, justifyContent: 'center', alignItems: 'center', gap: 4 },
  selected: { fontWeight: '600' },
  label: { fontSize: 10, fontWeight: '500', lineHeight: 13 },
  activeLabel: { color: '#a93217', fontSize: 13, fontWeight: '700' },
})

registerRootComponent(Root)
