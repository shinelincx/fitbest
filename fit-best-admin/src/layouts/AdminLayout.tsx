import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Layout, Menu, Dropdown, Avatar, Button, Drawer, Segmented } from 'antd'
import {
  DashboardOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  AppstoreOutlined,
  ShopOutlined,
  SafetyCertificateOutlined,
  InboxOutlined,
  PlaySquareOutlined,
  CustomerServiceOutlined,
  CloudUploadOutlined,
  SettingOutlined,
  LinkOutlined,
  LogoutOutlined,
  LockOutlined,
  UserOutlined,
  DownOutlined,
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
} from '@ant-design/icons'
import { Link, Outlet, useLocation, useMatches, useNavigate } from 'react-router-dom'
import { useAdminStore } from '@/store/admin'
import { stripBase } from '@/router/base'
import { BRAND_META, type BrandFilter } from '@/utils/brand'
import { roleLabels } from '@/utils/adminPermissions'
import { navigation, menuPages } from '@/router/menu'
import { api, type Catalog } from '@/pages/assets/data'

const { Sider, Header, Content } = Layout
const icons = {
  workspace: DashboardOutlined,
  members: TeamOutlined,
  training: ThunderboltOutlined,
  assets: AppstoreOutlined,
  stores: ShopOutlined,
  access: SafetyCertificateOutlined,
  lockers: InboxOutlined,
  content: PlaySquareOutlined,
  operations: CustomerServiceOutlined,
  publishing: CloudUploadOutlined,
  system: SettingOutlined,
  shortcuts: LinkOutlined,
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
  const [assetContext, setAssetContext] = useState<Catalog>()
  const selected = userDetail ? '/users' : pathname
  const currentGroup = navigation.find(group => group.pages.some(item => item.key === selected))?.key
  const [expanded, setExpanded] = useState<{ page: string; group?: string }>()
  const openGroup = expanded?.page === selected ? expanded.group : currentGroup
  const items = navigation.flatMap(group => {
    const children = group.pages.filter(item => (!item.allowed || item.allowed(admin))
      && (!item.assetAllowed || item.assetAllowed(assetContext?.actor === admin?.id ? assetContext : undefined)))
      .map(item => ({ key: item.key, label: item.label }))
    const Icon = icons[group.key as keyof typeof icons]
    return children.length ? [{ key: group.key, label: group.label, icon: <Icon aria-hidden="true" />, children }] : []
  })

  useEffect(() => {
    if (!admin?.id) return
    const controller = new AbortController()
    const cacheKey = 'fitbest-assets.' + admin.id + '.catalog'
    try {
      const cached = localStorage.getItem(cacheKey)
      if (cached) setAssetContext(JSON.parse(cached) as Catalog)
    } catch { /* 本机缓存不可用时从服务端读取 */ }
    const refresh = () => void api.context(controller.signal).then(value => {
      if (!controller.signal.aborted) setAssetContext(value)
    }).catch(() => {})
    refresh()
    window.addEventListener('online', refresh)
    return () => {
      controller.abort()
      window.removeEventListener('online', refresh)
    }
  }, [admin?.id])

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
      openKeys={openGroup ? [openGroup] : []}
      onOpenChange={keys => setExpanded({ page: selected, group: keys.at(-1) })}
      selectedKeys={[selected]}
      items={items}
      onClick={({ key }) => {
        setMobileMenu(false)
        if (menuPages.get(key)?.external) {
          window.open(key, '_blank', 'noopener')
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
            {userDetail && <Link className="admin-parent" to={`/users${location.search}`}>账号管理</Link>}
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
