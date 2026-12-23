import { registerRootComponent } from 'expo'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Linking, Platform, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import LaunchScreen from './LaunchScreen'
import { TabIcon, type QuickMode } from './SportIcons'
import DeviceHub from './DeviceHub'
import Challenges from './Challenges'
import Health from './Health'
import GoalSetup from './GoalSetup'
import CustomIntervals from './CustomIntervals'
import Explore from './Explore'
import type { CatalogEntry, ExploreKind } from './exploreCatalog'
import type { MachineType } from '../src/types'
import type { TrainingSettings } from './useMachineWorkout'
import { useTranslation } from 'react-i18next'
import Account from './Account'
import BodyReports from './BodyReports'
import DataManagement from './DataManagement'
import DoorAccess from './DoorAccess'
import EditProfile from './EditProfile'
import Equipment from './Equipment'
import Home, { type HomeAction } from './Home'
import Identities from './Identities'
import Lockers from './Lockers'
import Membership from './Membership'
import Messages from './Messages'
import PlanScreen from './PlanScreen'
import Profile, { type ProfileSection } from './Profile'
import Records from './Records'
import Reservations from './Reservations'
import ScanFlow, { DeviceLogin, type ScanResult } from './ScanFlow'
import Security from './Security'
import Settings, { type SettingsLink } from './Settings'
import Strength from './Strength'
import Warehouse from './Warehouse'
import { AutomaticUpdate } from './UpdatePrompt'
import OpenShare from './OpenShare'
import SharedWorkout from './SharedWorkout'
import { parseShareLink, type ShareLink } from './shareLink'
import { initializeSession } from './session'
import { subscribeToSessionCleared } from '../src/api/clientPlatform.native'
import { DeviceProvider, type DeviceType } from '../src/context/DeviceContext'
import { getLocalGuestAccount, getSessionUser, isCloudAccount, isCloudAuthed } from '../src/utils/auth'

const tabs = [
  { key: 'home', label: '运动' },
  { key: 'plan', label: '计划' },
  { key: 'challenge', label: '挑战' },
  { key: 'health', label: '健康' },
] as const

type Tab = typeof tabs[number]['key']
type Screen = Tab | ProfileSection | SettingsLink | 'scan' | 'equipment' | 'device-login' | 'strength' | 'fitness-setup'
  | 'plan-history' | 'open-share' | 'shared' | 'recover'
  | 'profile' | 'target' | 'custom' | 'explore' | 'official'

export function App({ launching = false }: { launching?: boolean }) {
  const { t } = useTranslation()
  const [stack, setStack] = useState<Screen[]>(['home'])
  const [autoSearch, setAutoSearch] = useState(false)
  const [watch, setWatch] = useState(false)
  const [quickMachine, setQuickMachine] = useState<MachineType>()
  const [workoutMachine, setWorkoutMachine] = useState<MachineType>('spin')
  const [explore, setExplore] = useState<{ machine: MachineType; kind: ExploreKind; resume?: CatalogEntry }>()
  const [preset, setPreset] = useState<{ machine: MachineType; settings?: TrainingSettings }>()
  const [scanned, setScanned] = useState<ScanResult>()
  const [selectedGym, setSelectedGym] = useState<string>()
  const [reservation, setReservation] = useState<string>()
  const [recordId, setRecordId] = useState<string>()
  const [planBusy, setPlanBusy] = useState(false)
  const [share, setShare] = useState<ShareLink>()
  const [incoming, setIncoming] = useState<ShareLink>()
  const [, refreshSession] = useState(0)
  const profileScroll = useRef(new Map<string, number>())
  // Deep links wait for home so they cannot unmount an active workout or form.
  const destination = stack.at(-1) ?? 'home'
  const fromLink = destination === 'home' && !quickMachine ? incoming : undefined
  const screen = fromLink ? 'shared' : destination
  const displayedShare = fromLink ?? share
  const handleBack = useRef<() => boolean>(() => false)
  const expired = isCloudAccount() && !isCloudAuthed()

  function navigate(next: Screen, initialRecord?: string) {
    if (next === 'records' || screen === 'records') setRecordId(initialRecord)
    setStack(current => current.at(-1) === next ? current : [...current, next])
  }

  function back() {
    if (fromLink) {
      setIncoming(undefined)
      return
    }
    setStack(current => current.length > 1 ? current.slice(0, -1) : ['home'])
  }

  function home() {
    setPreset(undefined)
    setWatch(false)
    if (!getSessionUser()) getLocalGuestAccount()
    setScanned(undefined)
    setRecordId(undefined)
    setSelectedGym(undefined)
    setReservation(undefined)
    setShare(undefined)
    setStack(['home'])
  }

  function continueAfterLogin() {
    const origin = stack.at(-2)
    if (origin === 'device-login' || (origin === 'reports' && scanned?.kind.startsWith('report-'))) return back()
    // Return to a list owned by the new session. Never replay a previous booking or locker selection.
    if (origin === 'membership' || origin === 'reports' || origin === 'reservations' || origin === 'lockers' || origin === 'profile') {
      setSelectedGym(undefined)
      setReservation(undefined)
      setScanned(undefined)
      setRecordId(undefined)
      return back()
    }
    home()
  }

  function afterSignIn() {
    if (getSessionUser()?.fitnessSetup === 'pending') setStack(current => [...current.slice(0, -1), 'fitness-setup'])
    else continueAfterLogin()
  }

  function acceptScan(result: ScanResult) {
    setPreset(undefined)
    setScanned(result)
    setAutoSearch(false)
    const next = result.kind === 'equipment' || result.kind === 'device-login' ? result.kind : 'reports'
    setStack(current => current.at(-2) === next ? current.slice(0, -1) : [...current.slice(0, -1), next])
  }

  function prepareMachine(machine: MachineType, settings?: TrainingSettings) {
    setPreset({ machine, settings })
    setAutoSearch(false)
    setScanned(undefined)
    navigate('equipment')
  }

  function chooseMode(machine: MachineType, mode: QuickMode) {
    if (mode === 'quick') {
      setQuickMachine(machine)
      return
    }
    setWorkoutMachine(machine)
    navigate(mode)
  }

  function homeAction(action: HomeAction) {
    if (action === 'search' || action === 'equipment') {
      setPreset(undefined)
      setAutoSearch(action === 'search')
      setScanned(undefined)
      navigate('equipment')
    } else if (action === 'reservations') {
      setReservation(undefined)
      navigate(action)
    } else navigate(action)
  }

  function profileAction(action: ProfileSection) {
    if (action === 'reports') setScanned(undefined)
    if (action === 'reservations') setReservation(undefined)
    if (action === 'lockers') setSelectedGym(undefined)
    navigate(action)
  }

  function viewShare(link: ShareLink) {
    setShare(link)
    setStack(current => [...current.slice(0, -1), 'shared'])
  }

  useEffect(() => subscribeToSessionCleared(() => refreshSession(n => n + 1)), [])
  useEffect(() => {
    let alive = true
    function receive(url: string | null | undefined) {
      const link = url && parseShareLink(url)
      if (alive && link) setIncoming(link)
    }
    const listener = Linking.addEventListener('url', event => receive(event.url))
    void Linking.getInitialURL().then(receive).catch(() => undefined)
    return () => { alive = false; listener.remove() }
  }, [])

  useLayoutEffect(() => {
    handleBack.current = () => {
      if (screen === 'home') return !!quickMachine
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
      case 'home': return <Home key={getSessionUser()?.id ?? 'guest'} navigate={homeAction} onMode={chooseMode}
        onExplore={(machine, kind) => { setExplore({ machine, kind }); navigate('explore') }} onWatch={() => setWatch(true)} />
      case 'explore': return explore && <Explore {...explore} onClose={back} onWatch={() => setWatch(true)}
        onEquipment={(machine, resume) => {
          setExplore({ ...explore, machine, resume })
          prepareMachine(machine)
        }} />
      case 'heart': return <DeviceHub heartOnly onClose={back} />
      case 'devices': return <DeviceHub onClose={back} onOpen={device => {
        if (device.type !== 'sled' && device.type !== 'rep' && device.type !== 'heartRate') prepareMachine(device.type)
      }} />
      case 'target': return <GoalSetup machine={workoutMachine} onClose={back} onWatch={() => setWatch(true)}
        onStart={settings => prepareMachine(workoutMachine, settings)} />
      case 'custom': return <CustomIntervals machine={workoutMachine} onClose={back}
        onStart={settings => prepareMachine(workoutMachine, settings)} />
      case 'challenge': return <Challenges navigate={navigate} />
      case 'health': return <Health navigate={(action, record) => {
        if (action === 'reports') setScanned(undefined)
        navigate(action, record)
      }} />
      case 'profile': {
        const owner = getSessionUser()?.id ?? 'guest'
        return <Profile key={owner} onClose={back} navigate={profileAction} readScrollTop={() => profileScroll.current.get(owner) ?? 0}
          onReportDraft={draftId => {
            setScanned(draftId ? { kind: 'report-import', value: draftId } : undefined)
            navigate('reports')
          }}
          onScrollTop={offset => profileScroll.current.set(owner, offset)} />
      }
      case 'account': return <Account onClose={back} onSignedIn={afterSignIn} onSignedOut={home}
        onRecover={() => setStack(current => [...current.slice(0, -1), 'recover'])} />
      case 'fitness-setup': return <EditProfile goals={false} setup onClose={continueAfterLogin} />
      case 'edit-profile':
      case 'goals': return <EditProfile goals={screen === 'goals'} onClose={back} />
      case 'plan':
      case 'official':
      case 'library':
      case 'plan-history': return <PlanScreen key={screen} initialView={screen === 'plan-history' ? 'history' : screen}
        onClose={back} onProfile={() => navigate('profile')} onBusyChange={setPlanBusy} onLogin={() => navigate('account')} />
      case 'records': return <Records initialId={recordId} onClose={back}
        onPlanHistory={() => navigate('plan-history')} onOpenShare={() => navigate('open-share')} />
      case 'open-share': return <OpenShare onOpen={viewShare} onClose={back} />
      case 'shared': return displayedShare && <SharedWorkout {...displayedShare} onClose={back} />
      case 'equipment': return <Equipment autoSearch={autoSearch} onClose={back}
        preset={preset}
        onNfc={() => navigate('nfc')}
        onRecords={id => { setAutoSearch(false); setScanned(undefined); navigate('records', id) }}
        connectedType={scanned?.kind === 'equipment' ? scanned.value as DeviceType : undefined} />
      case 'strength': return <Strength onClose={back} onRecords={id => navigate('records', id)} />
      case 'reports': return <BodyReports reportId={scanned?.kind === 'report-view' ? scanned.value : undefined}
        draftId={scanned?.kind === 'report-import' ? scanned.value : undefined} onClose={back}
        onLogin={(draftId?: string) => {
          if (draftId) setScanned({ kind: 'report-import', value: draftId })
          navigate('account')
        }} />
      case 'door': return <DoorAccess onClose={back} onLogin={() => navigate('account')} />
      case 'membership': return <Membership onClose={back} onLogin={() => navigate('account')} />
      case 'reservations': return <Reservations focusId={reservation} onClose={back} onLogin={() => navigate('account')}
        onLockers={gymId => { setSelectedGym(gymId); navigate('lockers') }} />
      case 'lockers': return <Lockers initialGym={selectedGym} onClose={back} onLogin={() => navigate('account')}
        onReserve={() => { setReservation(undefined); navigate('reservations') }} />
      case 'settings': return <Settings onClose={back} navigate={navigate} onLogout={home} />
      case 'recover':
      case 'security': return <Security recovery={screen === 'recover'} onClose={back} onLogout={home}
        onLogin={() => setStack(current => [...current.slice(0, -1), 'account'])}
        onIdentities={() => navigate('identities')} onData={() => navigate('data')} />
      case 'identities': return <Identities onClose={back} onLogin={() => navigate('account')} />
      case 'data': return <DataManagement onClose={back} />
      case 'warehouse': return <Warehouse onClose={back} />
      case 'messages': return <Messages onClose={back} onLogin={() => navigate('account')}
        onMembership={() => navigate('membership')}
        onReservation={id => { setReservation(id); navigate('reservations') }} />
      case 'scan':
      case 'nfc': return <ScanFlow mode={screen} onClose={back} onRoute={acceptScan} onShare={viewShare} />
      case 'device-login': return scanned ? <DeviceLogin scanId={scanned.value} onClose={back}
        onLogin={() => navigate('account')} /> : null
    }
  })()

  const whiteTop = screen === 'plan' ? planBusy : !['home', 'health', 'challenge', 'profile', 'devices', 'records', 'goals'].includes(screen)
  return <SafeAreaView edges={screen === 'explore' ? ['left', 'right'] : undefined}
    style={[styles.app, whiteTop && styles.white]} accessibilityElementsHidden={launching}
    importantForAccessibility={launching ? 'no-hide-descendants' : 'auto'} pointerEvents={launching ? 'none' : 'auto'}>
    <StatusBar barStyle="dark-content" />
    {expired && (screen === 'home' || screen === 'profile') &&
      <Pressable accessibilityRole="button" style={styles.notice} onPress={() => navigate('account')}>
        <Text style={styles.activeLabel}>{t('登录已过期，重新登录后继续同步训练记录')}</Text>
      </Pressable>}
    <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {content}
    </KeyboardAvoidingView>
    <AutomaticUpdate idle={!launching && screen === 'home' && !incoming && !watch && !quickMachine} />
    {!(screen === 'plan' && planBusy) && tabs.some(tab => tab.key === screen) && <View accessibilityRole="tablist" style={styles.navigation}>
      {tabs.map(({ key, label }) => {
        const active = key === screen
        return <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: active }}
          onPress={() => { if (!active) { setRecordId(undefined); setStack(key === 'home' ? ['home'] : ['home', key]) } }}
          style={styles.tab}>
          <TabIcon name={key} active={active} />
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.label, active && styles.selected]}>{t(label)}</Text>
        </Pressable>
      })}
    </View>}
    {quickMachine && <SafeAreaView style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Equipment quickStart preset={{ machine: quickMachine }}
        onClose={() => setQuickMachine(undefined)}
        onRecords={id => { setQuickMachine(undefined); navigate('records', id) }} />
    </SafeAreaView>}
    {watch && <SafeAreaView style={[StyleSheet.absoluteFill, styles.white]} accessibilityViewIsModal>
      <StatusBar barStyle="dark-content" />
      <DeviceHub heartOnly onClose={() => setWatch(false)} />
    </SafeAreaView>}
  </SafeAreaView>
}

export function Root() {
  const [boot, setBoot] = useState<'starting' | 'failed' | 'ready'>('starting')
  const [launching, setLaunching] = useState(true)
  const finishLaunch = useCallback(() => setLaunching(false), [])
  useEffect(() => {
    if (boot !== 'starting') return
    let mounted = true
    void initializeSession().then(() => { if (mounted) setBoot('ready') },
      () => { if (mounted) { finishLaunch(); setBoot('failed') } })
    return () => { mounted = false }
  }, [boot, finishLaunch])
  return <SafeAreaProvider>
    {boot === 'ready' ? <DeviceProvider><App launching={launching} /></DeviceProvider> : !launching &&
      <SafeAreaView style={styles.loading}>
        {boot === 'starting' ? <ActivityIndicator accessibilityLabel="正在恢复登录" color="#ff2436" /> : <>
          <Text>暂时无法恢复登录资料，请检查网络后重试。</Text>
          <Pressable accessibilityRole="button" style={styles.notice} onPress={() => setBoot('starting')}>
            <Text style={styles.activeLabel}>重新连接</Text>
          </Pressable>
        </>}
      </SafeAreaView>}
    {launching && <LaunchScreen onFinish={finishLaunch} />}
  </SafeAreaProvider>
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#f8f8f8' },
  white: { backgroundColor: 'white' },
  body: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 22, gap: 16, backgroundColor: '#fff' },
  notice: { minHeight: 46, paddingHorizontal: 18, backgroundColor: '#fcefe9', alignItems: 'center', justifyContent: 'center' },
  navigation: { backgroundColor: '#fff', flexDirection: 'row' },
  tab: { flex: 1, minHeight: 60, justifyContent: 'center', alignItems: 'center', gap: 4 },
  selected: { color: '#000', fontWeight: '600' },
  label: { color: '#777', fontSize: 10, fontWeight: '500', lineHeight: 13 },
  activeLabel: { color: '#a93217', fontSize: 13, fontWeight: '700' },
})

registerRootComponent(Root)
