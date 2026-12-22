import { registerRootComponent } from 'expo'
import { useEffect, useRef, useState } from 'react'
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import BarChart3 from 'lucide-react-native/icons/bar-chart-3'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import HomeIcon from 'lucide-react-native/icons/home'
import UserRound from 'lucide-react-native/icons/user-round'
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
import { DeviceProvider, type DeviceType } from '../src/context/DeviceContext'
import { getSessionUser } from '../src/utils/auth'

const tabs = [
  { key: 'home', label: '首页', Icon: HomeIcon },
  { key: 'plan', label: '计划', Icon: CalendarDays },
  { key: 'records', label: '记录', Icon: BarChart3 },
  { key: 'profile', label: '我的', Icon: UserRound },
] as const

type Tab = typeof tabs[number]['key']
type Screen = Tab | ProfileSection | SettingsLink | 'scan' | 'nfc' | 'equipment' | 'device-login' | 'strength' | 'messages' | 'library' | 'fitness-setup'

function App() {
  const { t } = useTranslation()
  const [stack, setStack] = useState<Screen[]>(['home'])
  const [autoSearch, setAutoSearch] = useState(false)
  const [scanned, setScanned] = useState<ScanResult>()
  const [selectedGym, setSelectedGym] = useState<string>()
  const [reservation, setReservation] = useState<string>()
  const [recordId, setRecordId] = useState<string>()
  const profileScroll = useRef(new Map<string, number>())
  const screen = stack.at(-1) ?? 'home'

  function navigate(next: Screen, initialRecord?: string) {
    if (next === 'records') setRecordId(initialRecord)
    setStack(current => current.at(-1) === next ? current : [...current, next])
  }

  function back() {
    setStack(current => current.length > 1 ? current.slice(0, -1) : ['home'])
  }

  function home() {
    setStack(['home'])
  }

  function continueAfterLogin() {
    if (stack.at(-2) === 'device-login' || (stack.at(-2) === 'reports' && scanned?.kind === 'report-import')) back()
    else home()
  }

  function afterSignIn() {
    if (getSessionUser()?.fitnessSetup === 'pending') setStack(current => [...current.slice(0, -1), 'fitness-setup'])
    else continueAfterLogin()
  }

  function acceptScan(result: ScanResult) {
    setScanned(result)
    setAutoSearch(false)
    const next = result.kind === 'equipment' || result.kind === 'device-login' ? result.kind : 'reports'
    setStack(current => current.at(-2) === next ? current.slice(0, -1) : [...current.slice(0, -1), next])
  }

  function homeAction(action: HomeAction) {
    if (action === 'search' || action === 'equipment') {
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

  useEffect(() => {
    if (screen === 'home' || screen === 'equipment' || screen === 'strength' || screen === 'fitness-setup') return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back()
      return true
    })
    return () => subscription.remove()
  }, [screen])

  const content = (() => {
    switch (screen) {
      case 'home': return <Home navigate={homeAction} />
      case 'profile': {
        const owner = getSessionUser()?.id ?? 'guest'
        return <Profile key={owner} navigate={profileAction} scrollTop={profileScroll.current.get(owner) ?? 0}
          onScrollTop={offset => profileScroll.current.set(owner, offset)} />
      }
      case 'account': return <Account onClose={back} onSignedIn={afterSignIn} onSignedOut={home} />
      case 'fitness-setup': return <EditProfile goals={false} setup onClose={continueAfterLogin} />
      case 'edit-profile':
      case 'goals': return <EditProfile goals={screen === 'goals'} onClose={back} />
      case 'plan':
      case 'library': return <PlanScreen initialView={screen === 'library' ? 'library' : 'plan'} onLogin={() => navigate('account')} />
      case 'records': return <Records initialId={recordId} onClose={back} />
      case 'equipment': return <Equipment autoSearch={autoSearch} onClose={back}
        onNfc={() => navigate('nfc')}
        onRecords={id => { setAutoSearch(false); setScanned(undefined); navigate('records', id) }}
        connectedType={scanned?.kind === 'equipment' ? scanned.value as DeviceType : undefined} />
      case 'strength': return <Strength onClose={back} />
      case 'reports': return <BodyReports reportId={scanned?.kind === 'report-view' ? scanned.value : undefined}
        draftId={scanned?.kind === 'report-import' ? scanned.value : undefined} onClose={back} onLogin={() => navigate('account')} />
      case 'door': return <DoorAccess onClose={back} onLogin={() => navigate('account')} />
      case 'membership': return <Membership onClose={back} onLogin={() => navigate('account')} />
      case 'reservations': return <Reservations focusId={reservation} onClose={back} onLogin={() => navigate('account')}
        onLockers={gymId => { setSelectedGym(gymId); navigate('lockers') }} />
      case 'lockers': return <Lockers initialGym={selectedGym} onClose={back} onLogin={() => navigate('account')}
        onReserve={() => { setReservation(undefined); navigate('reservations') }} />
      case 'settings': return <Settings onClose={back} navigate={navigate} />
      case 'security': return <Security onClose={back} onLogin={() => navigate('account')} onLogout={home} />
      case 'identities': return <Identities onClose={back} onLogin={() => navigate('account')} />
      case 'data': return <DataManagement onClose={back} />
      case 'warehouse': return <Warehouse onClose={back} />
      case 'messages': return <Messages onClose={back} onLogin={() => navigate('account')}
        onMembership={() => navigate('membership')}
        onReservation={id => { setReservation(id); navigate('reservations') }} />
      case 'scan':
      case 'nfc': return <ScanFlow mode={screen} onClose={back} onRoute={acceptScan} />
      case 'device-login': return scanned ? <DeviceLogin scanId={scanned.value} onClose={back}
        onLogin={() => navigate('account')} /> : null
    }
  })()

  return <SafeAreaView style={styles.app}>
    <View style={styles.body}>{content}</View>
    {tabs.some(tab => tab.key === screen) && <View accessibilityRole="tablist" style={styles.navigation}>
      {tabs.map(({ key, label, Icon }) => {
        const active = key === screen
        return <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: active }}
          onPress={() => { setRecordId(undefined); setStack(key === 'home' ? ['home'] : ['home', key]) }}
          style={[styles.tab, active && styles.selected]}>
          <Icon size={21} color={active ? '#a93217' : '#6b7280'} strokeWidth={active ? 2.3 : 1.8} />
          <Text style={active ? styles.activeLabel : styles.label}>{t(label)}</Text>
        </Pressable>
      })}
    </View>}
  </SafeAreaView>
}

function Root() {
  return <SafeAreaProvider><DeviceProvider><App /></DeviceProvider></SafeAreaProvider>
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#f5f6f7' },
  body: { flex: 1 },
  navigation: { backgroundColor: '#fff', borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#e1e4e9', flexDirection: 'row', padding: 6, gap: 4 },
  tab: { flex: 1, minHeight: 48, justifyContent: 'center', alignItems: 'center', gap: 2, borderRadius: 10 },
  selected: { backgroundColor: '#fcefe9' },
  label: { color: '#6b7280', fontSize: 13, fontWeight: '500' },
  activeLabel: { color: '#a93217', fontSize: 13, fontWeight: '700' },
})

registerRootComponent(Root)
