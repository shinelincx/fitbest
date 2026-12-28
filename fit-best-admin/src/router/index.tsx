import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate, useLocation } from 'react-router-dom'
import AuthGuard from './AuthGuard'
import { BASENAME } from './base'
import AdminLayout from '@/layouts/AdminLayout'
import { Result } from 'antd'
import { useAdminStore } from '@/store/admin'
import type { AdminInfo } from '@/api/admin'
import { canManageDoorAccess, isPlatform } from '@/utils/adminPermissions'
import { menuPages } from './menu'

const Login = lazy(() => import('@/pages/login'))
const Dashboard = lazy(() => import('@/pages/dashboard'))
const Users = lazy(() => import('@/pages/users'))
const UserDetail = lazy(() => import('@/pages/users/Detail'))
const Sessions = lazy(() => import('@/pages/sessions'))
const TrainingRecords = lazy(() => import('@/pages/training-records'))
const BodyMeasurements = lazy(() => import('@/pages/body-measurements'))
const DeviceSessions = lazy(() => import('@/pages/device-sessions'))
const Machines = lazy(() => import('@/pages/machines'))
const MachineModels = lazy(() => import('@/pages/machines/Models'))
const EquipmentAssets = lazy(() => import('@/pages/assets'))
const Gyms = lazy(() => import('@/pages/gyms'))
const Events = lazy(() => import('@/pages/events'))
const Feedback = lazy(() => import('@/pages/feedback'))
const MessageRecords = lazy(() => import('@/pages/message-records'))
const DoorUsers = lazy(() => import('@/pages/door-access/Users'))
const DoorAccess = lazy(() => import('@/pages/door-access'))
const HikConfiguration = lazy(() => import('@/pages/door-access/Operations').then(module => ({ default: module.HikConfiguration })))
const DoorLogs = lazy(() => import('@/pages/door-access/Operations').then(module => ({ default: module.DoorLogs })))
const DoorMembers = lazy(() => import('@/pages/door-access/Members'))
const Membership = lazy(() => import('@/pages/membership'))
const StoreReservations = lazy(() => import('@/pages/StoreReservations'))
const StoreReservationSettings = lazy(() => import('@/pages/StoreReservationSettings'))
const StoreLockers = lazy(() => import('@/pages/StoreLockers'))
const Audit = lazy(() => import('@/pages/audit'))
const Accounts = lazy(() => import('@/pages/system/Accounts'))
const Organizations = lazy(() => import('@/pages/system/Organizations'))
const Roles = lazy(() => import('@/pages/system/Roles'))
const Catalog = lazy(() => import('@/pages/system/Catalog'))
const Regions = lazy(() => import('@/pages/system/Regions'))
const MachineNavigation = lazy(() => import('@/pages/system/MachineNavigation'))
const GymSettings = lazy(() => import('@/pages/system/GymSettings'))
const Password = lazy(() => import('@/pages/system/Password'))
const Website = lazy(() => import('@/pages/system/Website'))
const AppReleases = lazy(() => import('@/pages/system/AppReleases'))
const PlatformTrainingContent = lazy(() => import('@/pages/training-content'))
const MapCatalog = lazy(() => import('@/pages/map-scenes/MapCatalog'))
const MapScenes = lazy(() => import('@/pages/map-scenes/MapScenes'))
const ModeTemplates = lazy(() => import('@/pages/mode-templates'))
const EquipmentContent = lazy(() => import('@/pages/equipment-content'))

function PageLoading() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '50vh', color: '#8c8c8c' }}>
      加载中…
    </div>
  )
}

const withSuspense = (el: React.ReactNode) => (
  <Suspense fallback={<PageLoading />}>{el}</Suspense>
)

function Restricted({ allowed, children }: {
  allowed: (admin: AdminInfo | null) => boolean
  children: React.ReactNode
}) {
  const admin = useAdminStore((s) => s.admin)
  if (!admin) return <PageLoading />
  return allowed(admin) ? withSuspense(children) : <Result status="403" title="无权访问此页面" />
}

function screen(path: string, component: React.ReactNode) {
  const menu = menuPages.get('/' + path)
  const allowed = menu?.allowed
  return { path, handle: menu?.label, element: allowed ? <Restricted allowed={allowed}>{component}</Restricted> : withSuspense(component) }
}

function LegacyReservationSettings({ target }: { target: 'rules' | 'schedule' }) {
  const { search } = useLocation()
  return <Navigate replace to={'/store-reservations/' + target + search} />
}

function LegacyLockerHistory() {
  const { search } = useLocation()
  return <Navigate replace to={'/store-lockers/operations' + search} />
}

function LegacyDoorAccess() {
  const { search } = useLocation()
  const view = new URLSearchParams(search).get('view')
  const legacyViews = new Map([
    ['accounts', 'grants'], ['applications', 'applications'], ['grants', 'grants'],
    ['hik', 'hik-setup'], ['devices', 'devices'], ['logs', 'passages'],
  ])
  return <Navigate replace to={'/door-access/' + (legacyViews.get(view ?? '') ?? 'users')} />
}

export const router = createBrowserRouter(
  [
  {
    path: '/login',
    element: withSuspense(<Login />),
  },
  { path: '/maps', element: withSuspense(<MapCatalog />) },
  { path: '/setup', element: withSuspense(<Password setup />) },
  {
    element: <AuthGuard />,
    children: [
      {
        path: '/',
        element: <AdminLayout />,
        children: [
          { index: true, element: <Navigate to="/dashboard" replace /> },
          screen('dashboard', <Dashboard />),
          screen('users', <Users />),
          screen('sessions', <Sessions />),
          screen('training-records', <TrainingRecords />),
          screen('body-measurements', <BodyMeasurements />),
          { path: 'member-body-summaries', element: <Navigate to="/users?view=body-and-fitness" replace /> },
          screen('device-sessions', <DeviceSessions />),
          screen('machines', <Machines />),
          screen('equipment-assets', <EquipmentAssets key="ledger" />),
          screen('equipment-assets/installation', <EquipmentAssets key="installation" view="installation" />),
          screen('equipment-assets/work-orders', <EquipmentAssets key="work-orders" view="work-orders" />),
          screen('equipment-assets/offline', <EquipmentAssets key="offline" view="offline" />),
          screen('equipment-assets/conflicts', <EquipmentAssets key="conflicts" view="conflicts" />),
          screen('equipment-assets/model-specs', <EquipmentAssets key="model-specs" view="model-specs" />),
          screen('equipment-assets/serial-rules', <EquipmentAssets key="serial-rules" view="serial-rules" />),
          screen('equipment-assets/warehouses', <EquipmentAssets key="warehouses" view="warehouses" />),
          screen('equipment-assets/dealers', <EquipmentAssets key="dealers" view="dealers" />),
          screen('equipment-assets/dealer-credit', <EquipmentAssets key="dealer-credit" view="dealer-credit" />),
          screen('equipment-assets/staff', <EquipmentAssets key="staff" view="staff" />),
          screen('equipment-assets/dealer-stores', <EquipmentAssets key="dealer-stores" view="dealer-stores" />),
          screen('equipment-assets/maintenance-plans', <EquipmentAssets key="maintenance-plans" view="maintenance-plans" />),
          screen('equipment-assets/parts', <EquipmentAssets key="parts" view="parts" />),
          screen('training-plans', <PlatformTrainingContent key="plan" kind="plan" />),
          screen('exercise-library', <PlatformTrainingContent key="exercise" kind="exercise" />),
          screen('equipment-content', <EquipmentContent key="VOD" />),
          screen('equipment-content/scenic', <EquipmentContent key="SCENIC" view="SCENIC" />),
          screen('equipment-content/coaches', <EquipmentContent key="COACH" view="COACH" />),
          screen('equipment-content/map-scenes', <MapScenes />),
          screen('equipment-content/mode-templates', <ModeTemplates />),
          screen('equipment-content/import', <EquipmentContent key="import" view="import" />),
          screen('machine-models', <MachineModels />),
          screen('gyms', <Gyms />),
          screen('events', <Events />),
          screen('feedback', <Feedback />),
          screen('message-records', <MessageRecords />),
          screen('store-reservations', <StoreReservations key="bookings" />),
          screen('store-reservations/rules', <StoreReservationSettings key="rules" view="rules" />),
          screen('store-reservations/schedule', <StoreReservationSettings key="schedule" view="schedule" />),
          { path: 'store-reservations/exceptions', element: <LegacyReservationSettings target="schedule" /> },
          { path: 'store-reservations/closures', element: <LegacyReservationSettings target="schedule" /> },
          { path: 'store-reservations/verification', element: <LegacyReservationSettings target="rules" /> },
          screen('store-lockers', <StoreLockers key="cabinets" />),
          screen('store-lockers/boxes', <StoreLockers key="boxes" view="boxes" />),
          screen('store-lockers/operations', <StoreLockers key="operations" view="operations" />),
          { path: 'store-lockers/history', element: <LegacyLockerHistory /> },
          screen('store-lockers/audit', <StoreLockers key="audit" view="audit" />),
          screen('door-members', <DoorMembers />),
          screen('membership', <Membership key="cards" />),
          screen('membership/products', <Membership key="products" view="products" />),
          screen('membership/entry-price', <Membership key="entry-price" view="entry-price" />),
          screen('membership/changes', <Membership key="changes" view="changes" />),
          screen('membership/entries', <Membership key="entries" view="entries" />),
          screen('membership/expiry-contacts', <Membership key="contacts" view="contacts" />),
          screen('membership/billing-reviews', <Membership key="reviews" view="reviews" />),
          { path: 'door-access/applications', handle: '门禁申请审核',
            element: <Restricted allowed={isPlatform}><DoorAccess key="applications" view="applications" /></Restricted> },
          { path: 'door-access/grants', handle: '通行授权',
            element: <Restricted allowed={canManageDoorAccess}><DoorAccess key="grants" view="grants" /></Restricted> },
          { path: 'door-access/enrollment', handle: '凭证代录',
            element: <Restricted allowed={canManageDoorAccess}><DoorAccess key="enrollment" view="enrollment" /></Restricted> },
          screen('door-access/devices', <DoorAccess key="devices" view="devices" />),
          screen('door-access/users', <DoorUsers />),
          screen('door-access/hik-setup', <HikConfiguration />),
          { path: 'door-access/hik-app', element: <Navigate to="/door-access/hik-setup" replace /> },
          { path: 'door-access/hik-teams', element: <Navigate to="/door-access/hik-setup" replace /> },
          { path: 'door-access/control-access', element: <Navigate to="/door-access/devices" replace /> },
          screen('door-access/passages', <DoorLogs key="passages" view="passages" />),
          screen('door-access/logs', <DoorLogs key="logs" view="logs" />),
          screen('audit', <Audit />),
          screen('system/accounts', <Accounts />),
          screen('system/organizations', <Organizations />),
          screen('system/roles', <Roles />),
          screen('system/catalog', <Catalog />),
          screen('system/catalog/regions', <Regions />),
          screen('system/machine-navigation', <MachineNavigation key="navigation" />),
          screen('system/machine-navigation/bluetooth', <MachineNavigation key="bluetooth" view="bluetooth" />),
          screen('system/machine-navigation/resistance', <MachineNavigation key="resistance" view="resistance" />),
          screen('system/gym-settings', <GymSettings />),
          screen('system/website', <Website key="content" />),
          screen('system/website/history', <Website key="history" view="history" />),
          screen('system/app-releases', <AppReleases key="ios" />),
          screen('system/app-releases/android', <AppReleases key="android" platform="android" />),
          { path: 'users/:id', handle: '用户详情', element: withSuspense(<UserDetail />) },
          { path: 'my-password', handle: '修改密码', element: withSuspense(<Password />) },
          { path: 'door-access', element: <LegacyDoorAccess /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
  ],
  { basename: BASENAME },
)
