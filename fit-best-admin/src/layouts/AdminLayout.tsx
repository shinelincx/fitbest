import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Layout, Menu, Dropdown, Avatar, Button, Drawer, Segmented } from 'antd'
import {
  DashboardOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  AppstoreOutlined,
  ShopOutlined,
  CalendarOutlined,
  FileTextOutlined,
  BellOutlined,
  LogoutOutlined,
  LockOutlined,
  UserOutlined,
  HeartOutlined,
  MobileOutlined,
  LinkOutlined,
  DownOutlined,
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
} from '@ant-design/icons'
import { Link, Outlet, useLocation, useMatches, useNavigate } from 'react-router-dom'
import { useAdminStore } from '@/store/admin'
import { stripBase } from '@/router/base'
import { BRAND_META, type BrandFilter } from '@/utils/brand'
import { canViewBodySummary, canAccessFeedback, canAccessWebsite, canManageAccounts, canManageDoorAccess, isPlatform, roleLabels } from '@/utils/adminPermissions'

const { Sider, Header, Content } = Layout
const menuItems = [
  { key: '/dashboard', icon: <DashboardOutlined aria-hidden="true" />, label: '概览' },
  { key: '/users', icon: <TeamOutlined aria-hidden="true" />, label: '用户管理' },
  {
    key: 'train',
    icon: <ThunderboltOutlined aria-hidden="true" />,
    label: '训练',
    children: [
      { key: '/training-records', icon: <HeartOutlined aria-hidden="true" />, label: '品牌训练记录' },
      { key: '/device-sessions', icon: <MobileOutlined aria-hidden="true" />, label: '手环 / 器械会话' },
    ],
  },
  { key: '/sessions', icon: <AppstoreOutlined aria-hidden="true" />, label: '训练记录' },
  { key: '/member-body-summaries', icon: <HeartOutlined aria-hidden="true" />, label: '会员身体摘要' },
  { key: '/body-measurements', icon: <HeartOutlined aria-hidden="true" />, label: '体测记录' },
  { key: '/machines', icon: <AppstoreOutlined aria-hidden="true" />, label: '器械' },
  { key: '/equipment-assets', icon: <AppstoreOutlined aria-hidden="true" />, label: '器械资产' },
  { key: '/machine-models', icon: <AppstoreOutlined aria-hidden="true" />, label: '器械型号' },
  { key: '/gyms', icon: <ShopOutlined aria-hidden="true" />, label: '门店' },
  { key: '/store-reservations', icon: <CalendarOutlined aria-hidden="true" />, label: '门店预约' },
  { key: '/store-lockers', icon: <LockOutlined aria-hidden="true" />, label: '储物柜管理' },
  { key: '/door-members', icon: <TeamOutlined aria-hidden="true" />, label: '会员信息' },
  { key: '/membership', icon: <FileTextOutlined aria-hidden="true" />, label: '会员卡务' },
  { key: '/door-access', icon: <LockOutlined aria-hidden="true" />, label: '门禁管理' },
  { key: '/events', icon: <CalendarOutlined aria-hidden="true" />, label: '赛事' },
  { key: '/feedback', icon: <FileTextOutlined aria-hidden="true" />, label: '意见反馈' },
  { key: '/message-records', icon: <BellOutlined aria-hidden="true" />, label: '消息记录' },
  { key: '/audit', icon: <FileTextOutlined aria-hidden="true" />, label: '审计日志' },
  {
    key: 'pwa-apps',
    type: 'group' as const,
    label: 'PWA 应用',
    children: [
      { key: 'ext:fitbest', icon: <LinkOutlined aria-hidden="true" />, label: 'FITBEST 训练端' },
      { key: 'ext:hyrox', icon: <LinkOutlined aria-hidden="true" />, label: 'HYROX 训练端' },
      { key: 'ext:btwe', icon: <LinkOutlined aria-hidden="true" />, label: 'BTWE 训练端' },
    ],
  },
]

const EXT_LINKS: Record<string, string> = {
  'ext:fitbest': '/fitbest/',
  'ext:hyrox': '/hyrox/',
  'ext:btwe': '/btwe/',
}

export default function AdminLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const pathname = stripBase(location.pathname)
  const matches = useMatches()
  const title = (matches.at(-1)?.handle as string | undefined) ?? '运营后台'
  const userDetail = pathname.startsWith('/users/')
  const showBrand = userDetail || ['/dashboard', '/users', '/training-records', '/device-sessions'].includes(pathname)
  const content = useRef<HTMLElement>(null)
  const [collapsed, setCollapsed] = useState(() => window.matchMedia('(max-width: 991px)').matches)
  const [mobileMenu, setMobileMenu] = useState(false)
  const [brand, setBrand] = useState<BrandFilter>(() => {
    try {
      const raw = localStorage.getItem('fitbest-admin:brand-filter')
      if (raw === 'hyrox' || raw === 'btwe' || raw === 'all') return raw
    } catch {
      // ignore
    }
    return 'all'
  })
  const admin = useAdminStore((s) => s.admin)
  const logout = useAdminStore((s) => s.logout)
  const fetchMe = useAdminStore((s) => s.fetchMe)
  const maintenanceItems = [
    ...(canManageAccounts(admin) ? [{
      key: 'system-management', type: 'group' as const, label: '系统管理',
      children: [
        { key: '/system/accounts', label: '管理账号' },
        { key: '/system/organizations', label: '组织管理' },
        { key: '/system/roles', label: '角色权限' },
        ...(isPlatform(admin) ? [{ key: '/system/app-releases', label: 'App 版本发布' }] : []),
      ],
    }] : []),
    ...(isPlatform(admin) ? [
      { key: '/equipment-content', label: '器械内容' },
      { key: '/training-plans', label: '计划管理' },
      { key: '/exercise-library', label: '动作库管理' },
      { key: '/system/catalog', label: '数据字典' },
      { key: '/system/machine-navigation', label: '器械导航与蓝牙规则' },
      { key: '/system/gym-settings', label: '门店设置' },
    ] : []),
    ...(canAccessWebsite(admin) ? [{ key: '/system/website', label: '官网管理' }] : []),
  ]

  useEffect(() => {
    try {
      localStorage.setItem('fitbest-admin:brand-filter', brand)
    } catch {
      // ignore
    }
    // 派发事件让各页面订阅者重新拉数
    window.dispatchEvent(new CustomEvent('brand-filter-change', { detail: brand }))
  }, [brand])

  useEffect(() => {
    if (!admin) fetchMe()
  }, [admin, fetchMe])

  useEffect(() => {
    const tablet = window.matchMedia('(max-width: 991px)')
    const mobile = window.matchMedia('(max-width: 767px)')
    const resizeSidebar = (event: MediaQueryListEvent) => setCollapsed(event.matches)
    const closeDrawer = (event: MediaQueryListEvent) => { if (!event.matches) setMobileMenu(false) }
    tablet.addEventListener('change', resizeSidebar)
    mobile.addEventListener('change', closeDrawer)
    return () => {
      tablet.removeEventListener('change', resizeSidebar)
      mobile.removeEventListener('change', closeDrawer)
    }
  }, [])

  useLayoutEffect(() => { if (content.current) content.current.scrollTop = 0 }, [pathname])

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const menu = (inlineCollapsed = false) => (
    <Menu
      className="admin-menu"
      aria-label="运营后台导航"
      theme="dark"
      mode="inline"
      inlineCollapsed={inlineCollapsed}
      defaultOpenKeys={pathname === '/training-records' || pathname === '/device-sessions' ? ['train'] : undefined}
      selectedKeys={[userDetail ? '/users' : pathname]}
      items={[...menuItems.filter(({ key }) =>
        (key !== '/member-body-summaries' || canViewBodySummary(admin)) && (key !== '/feedback' || canAccessFeedback(admin)) && (!['/door-access', '/door-members', '/membership', '/store-reservations', '/store-lockers'].includes(key) || canManageDoorAccess(admin))
        && (!['/body-measurements', '/message-records'].includes(key) || isPlatform(admin))
      ), ...maintenanceItems]}
      onClick={({ key }) => {
        setMobileMenu(false)
        if (key.startsWith('ext:')) {
          const url = EXT_LINKS[key]
          if (url) window.open(url, '_blank', 'noopener')
        } else {
          navigate(key)
        }
      }}
    />
  )

  return (
    <Layout className="admin-shell">
      <a className="admin-skip-link" href="#admin-main-content" onClick={event => { event.preventDefault(); content.current?.focus() }}>跳到主内容</a>
      <Sider className="admin-sidebar" collapsed={collapsed} trigger={null} width={220} collapsedWidth={80}>
        <Link to="/dashboard" className="admin-brand">
          <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" />
          <span className={collapsed ? 'admin-sr-only' : undefined}><strong>FITBEST</strong><small>运营管理后台</small></span>
        </Link>
        {menu(collapsed)}
      </Sider>
      <Layout className="admin-main">
        <Header className="admin-topbar">
          <div className="admin-topbar-start">
            <Button className="admin-desktop-toggle" type="text" aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} onClick={() => setCollapsed(!collapsed)} />
            <Button className="admin-mobile-toggle" type="text" aria-label="打开导航" aria-expanded={mobileMenu}
              icon={<MenuOutlined />} onClick={() => setMobileMenu(true)} />
            {userDetail && <Link className="admin-parent" to={`/users${location.search}`}>用户管理</Link>}
            {userDetail && <span className="admin-parent" aria-hidden="true">/</span>}
            <h1 id="admin-page-title">{title}</h1>
          </div>
          <div className="admin-topbar-tools">
            {showBrand && <Segmented<BrandFilter> className="admin-brand-filter" aria-label="品牌范围" value={brand} onChange={setBrand} options={[
              { value: 'all', label: '全部' },
              { value: 'hyrox', label: <span style={{ color: '#a12b1f' }}>{BRAND_META.hyrox.label}</span> },
              { value: 'btwe', label: <span style={{ color: BRAND_META.btwe.color }}>{BRAND_META.btwe.label}</span> },
            ]} />}
            {admin && (
              <Dropdown placement="bottomRight" trigger={['click']} menu={{
                items: [
                  { type: 'group', label: [admin.name, roleLabels[admin.role], admin.orgName, admin.gymName].filter(Boolean).join(' · ') },
                  { label: '修改密码', icon: <LockOutlined aria-hidden="true" />, key: 'change-password', onClick: () => navigate('/my-password') },
                  { label: '退出登录', icon: <LogoutOutlined aria-hidden="true" />, key: 'logout', onClick: handleLogout },
                ],
              }}>
                <Button className="admin-account" type="text" aria-label={`账号菜单，${admin.name}`}>
                  <Avatar size={28} icon={<UserOutlined aria-hidden="true" />} />
                  <span className="admin-account-name">{admin.name}</span>
                  <DownOutlined aria-hidden="true" />
                </Button>
              </Dropdown>
            )}
          </div>
        </Header>
        <Content id="admin-main-content" className="admin-content" aria-labelledby="admin-page-title" ref={content} tabIndex={-1}>
          <Outlet />
        </Content>
      </Layout>
      <Drawer className="admin-nav-drawer" title="运营后台导航" open={mobileMenu} placement="left" size={248}
        styles={{ body: { padding: 0, background: '#0f1115' } }} onClose={() => setMobileMenu(false)}
        focusable={{ trap: true, focusTriggerAfterClose: true }}>
        {menu()}
      </Drawer>
    </Layout>
  )
}
