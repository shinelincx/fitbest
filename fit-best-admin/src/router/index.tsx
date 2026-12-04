import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import AuthGuard from './AuthGuard'
import { BASENAME } from './base'
import AdminLayout from '@/layouts/AdminLayout'
import { Result } from 'antd'
import { useAdminStore } from '@/store/admin'
import type { AdminInfo } from '@/api/admin'
import { canViewBodySummary, canAccessFeedback, canAccessWebsite, canManageAccounts, canManageDoorAccess, isPlatform } from '@/utils/adminPermissions'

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
const DoorAccess = lazy(() => import('@/pages/door-access'))
const BodySummaries = lazy(() => import('@/pages/body-measurements/BodySummaries'))
const DoorMembers = lazy(() => import('@/pages/door-access/Members'))
const Membership = lazy(() => import('@/pages/membership'))
const StoreReservations = lazy(() => import('@/pages/StoreReservations'))
const StoreLockers = lazy(() => import('@/pages/StoreLockers'))
const Audit = lazy(() => import('@/pages/audit'))
const Accounts = lazy(() => import('@/pages/system/Accounts'))
const Organizations = lazy(() => import('@/pages/system/Organizations'))
const Roles = lazy(() => import('@/pages/system/Roles'))
const Catalog = lazy(() => import('@/pages/system/Catalog'))
const MachineNavigation = lazy(() => import('@/pages/system/MachineNavigation'))
const GymSettings = lazy(() => import('@/pages/system/GymSettings'))
const Password = lazy(() => import('@/pages/system/Password'))
const Website = lazy(() => import('@/pages/system/Website'))
const AppReleases = lazy(() => import('@/pages/system/AppReleases'))
const PlatformTrainingContent = lazy(() => import('@/pages/training-content'))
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

export const router = createBrowserRouter(
  [
  {
    path: '/login',
    element: withSuspense(<Login />),
  },
  { path: '/setup', element: withSuspense(<Password setup />) },
  {
    element: <AuthGuard />,
    children: [
      {
        path: '/',
        element: <AdminLayout />,
        children: [
          { index: true, element: <Navigate to="/dashboard" replace /> },
          { path: 'dashboard', handle: '运营概览', element: withSuspense(<Dashboard />) },
          { path: 'users', handle: '用户管理', element: withSuspense(<Users />) },
          { path: 'users/:id', handle: '用户详情', element: withSuspense(<UserDetail />) },
          { path: 'sessions', handle: '训练记录', element: withSuspense(<Sessions />) },
          { path: 'training-records', handle: '品牌训练记录', element: withSuspense(<TrainingRecords />) },
          { path: 'member-body-summaries', handle: '会员身体摘要', element: <Restricted allowed={canViewBodySummary}><BodySummaries /></Restricted> },
          { path: 'body-measurements', handle: '体测记录', element: <Restricted allowed={isPlatform}><BodyMeasurements /></Restricted> },
          { path: 'device-sessions', handle: '手环 / 器械会话', element: withSuspense(<DeviceSessions />) },
          { path: 'machines', handle: '器械管理', element: withSuspense(<Machines />) },
          { path: 'equipment-assets', handle: '器械资产管理', element: withSuspense(<EquipmentAssets />) },
          { path: 'training-plans', handle: '计划管理', element: <Restricted allowed={isPlatform}><PlatformTrainingContent key="plan" kind="plan" /></Restricted> },
          { path: 'exercise-library', handle: '动作库管理', element: <Restricted allowed={isPlatform}><PlatformTrainingContent key="exercise" kind="exercise" /></Restricted> },
          { path: 'equipment-content', handle: '器械内容', element: <Restricted allowed={isPlatform}><EquipmentContent /></Restricted> },
          { path: 'machine-models', handle: '器械型号', element: withSuspense(<MachineModels />) },
          { path: 'gyms', handle: '门店管理', element: withSuspense(<Gyms />) },
          { path: 'events', handle: '赛事管理', element: withSuspense(<Events />) },
          { path: 'feedback', handle: '意见反馈', element: <Restricted allowed={canAccessFeedback}><Feedback /></Restricted> },
          { path: 'message-records', handle: '消息记录', element: <Restricted allowed={isPlatform}><MessageRecords /></Restricted> },
          { path: 'store-reservations', handle: '门店预约', element: <Restricted allowed={canManageDoorAccess}><StoreReservations /></Restricted> },
          { path: 'store-lockers', handle: '储物柜管理', element: <Restricted allowed={canManageDoorAccess}><StoreLockers /></Restricted> },
          { path: 'door-members', handle: '会员信息', element: <Restricted allowed={canManageDoorAccess}><DoorMembers /></Restricted> },
          { path: 'membership', handle: '会员卡务', element: <Restricted allowed={canManageDoorAccess}><Membership /></Restricted> },
          { path: 'door-access', handle: '门禁管理', element: <Restricted allowed={canManageDoorAccess}><DoorAccess /></Restricted> },
          { path: 'audit', handle: '审计日志', element: withSuspense(<Audit />) },
          { path: 'my-password', handle: '修改密码', element: withSuspense(<Password />) },
          { path: 'system/accounts', handle: '管理账号', element: <Restricted allowed={canManageAccounts}><Accounts /></Restricted> },
          { path: 'system/organizations', handle: '组织管理', element: <Restricted allowed={canManageAccounts}><Organizations /></Restricted> },
          { path: 'system/roles', handle: '角色权限', element: <Restricted allowed={canManageAccounts}><Roles /></Restricted> },
          { path: 'system/catalog', handle: '数据字典', element: <Restricted allowed={isPlatform}><Catalog /></Restricted> },
          { path: 'system/machine-navigation', handle: '器械导航与蓝牙规则', element: <Restricted allowed={isPlatform}><MachineNavigation /></Restricted> },
          { path: 'system/gym-settings', handle: '门店设置', element: <Restricted allowed={isPlatform}><GymSettings /></Restricted> },
          { path: 'system/website', handle: '官网管理', element: <Restricted allowed={canAccessWebsite}><Website /></Restricted> },
          { path: 'system/app-releases', handle: 'App 版本发布', element: <Restricted allowed={isPlatform}><AppReleases /></Restricted> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
  ],
  { basename: BASENAME },
)
