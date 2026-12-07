import type { AdminInfo } from '@/api/admin'
import { canAccessFeedback, canAccessWebsite, canManageAccounts, canManageDoorAccess, canViewBodySummary, isPlatform } from '@/utils/adminPermissions'
import type { Catalog } from '@/pages/assets/data'

type Access = (admin: AdminInfo | null) => boolean
type CatalogAccess = (context?: Catalog) => boolean
type MenuPage = { key: string; label: string; allowed?: Access; assetAllowed?: CatalogAccess; external?: boolean }

export const assetManager: Access = admin => isPlatform(admin) || admin?.role === 'org_admin'
const channelOperations: CatalogAccess = context => Boolean(context?.dealers?.some(dealer => dealer.dispatcher))
const page = (key: string, label: string, allowed?: Access, assetAllowed?: CatalogAccess): MenuPage =>
  ({ key, label, allowed, assetAllowed })
const door = (key: string, label: string, allowed: Access = canManageDoorAccess) => page(key, label, allowed)
const platform = (key: string, label: string) => page(key, label, isPlatform)
const asset = (key: string, label: string, allowed?: Access, assetAllowed?: CatalogAccess) =>
  page('/equipment-assets' + (key ? '/' + key : ''), label, allowed, assetAllowed)

export const navigation: { key: string; label: string; pages: MenuPage[] }[] = [
  { key: 'workspace', label: '工作台', pages: [page('/dashboard', '运营概览')] },
  { key: 'members', label: '用户管理', pages: [
    page('/users', '账号管理'), door('/door-members', '会员档案'),
    page('/member-body-summaries', '会员身体摘要', canViewBodySummary), platform('/body-measurements', '体测记录'),
  ] },
  { key: 'membership', label: '会员卡管理', pages: [
    door('/membership', '会员卡台账'), door('/membership/products', '会员卡产品'),
    door('/membership/entry-price', '储值入场价'), door('/membership/changes', '卡务审批与退款'),
    door('/membership/entries', '消费与充值流水'), door('/membership/expiry-contacts', '临期待联系'),
    door('/membership/billing-reviews', '迟到入场核对'),
  ] },
  { key: 'training', label: '训练管理', pages: [
    page('/training-records', '品牌训练记录'), page('/sessions', '器械训练记录'), page('/device-sessions', '手环与器械会话'),
  ] },
  { key: 'assets', label: '器械资产', pages: [
    asset('', '资产台账'), asset('installation', '安装待建账'), asset('work-orders', '售后工单'),
    asset('offline', '离线同步'), asset('conflicts', '离线冲突处理', undefined, channelOperations),
    page('/machines', '存量器械与 NFC'), page('/machine-models', '器械型号'),
    asset('model-specs', '型号规格与附件', assetManager), asset('serial-rules', 'SN 编码规则', assetManager),
    asset('warehouses', '仓库档案', assetManager), asset('dealers', '渠道商档案', assetManager),
    asset('dealer-credit', '渠道授信与账期', assetManager), asset('staff', '资产作业人员', assetManager),
    asset('dealer-stores', '渠道交付门店', assetManager),
    asset('maintenance-plans', '保养计划', undefined, context => channelOperations(context) || Boolean(context?.plans?.length)),
    asset('parts', '配件库存', undefined, context => channelOperations(context) || Boolean(context?.parts?.length)),
  ] },
  { key: 'stores', label: '门店与预约', pages: [
    page('/gyms', '门店管理'), door('/store-reservations', '预约记录'),
    door('/store-reservations/rules', '预约规则', assetManager),
    door('/store-reservations/schedule', '每周排班', assetManager),
    door('/store-reservations/exceptions', '日期例外', assetManager),
    door('/store-reservations/closures', '临时闭店', assetManager),
    platform('/store-reservations/verification', '预约入口验收'),
  ] },
  { key: 'access', label: '门禁管理', pages: [
    platform('/door-access/applications', '门禁申请审核'), door('/door-access/grants', '通行授权'),
    door('/door-access/enrollment', '凭证代录'), platform('/door-access/hik-app', '海康应用配置'),
    door('/door-access/hik-teams', '海康团队授权', assetManager),
    platform('/door-access/control-access', '控门权限'), door('/door-access/devices', '门禁设备'),
    door('/door-access/passages', '人员通行记录'), door('/door-access/logs', '门禁操作日志'),
  ] },
  { key: 'lockers', label: '储物柜', pages: [
    door('/store-lockers', '柜机管理'), door('/store-lockers/boxes', '箱格监控'),
    door('/store-lockers/operations', '储物存取与处置记录'), door('/store-lockers/history', '柜机开箱记录'),
    door('/store-lockers/audit', '柜机操作审计'),
  ] },
  { key: 'content', label: '训练内容', pages: [
    platform('/equipment-content', '视频点播'), platform('/equipment-content/scenic', '实景视频'),
    platform('/equipment-content/coaches', '教练档案'), platform('/equipment-content/programs', '训练程序'),
    platform('/training-plans', '训练计划'), platform('/exercise-library', '动作库'),
    platform('/equipment-content/import', '旧库批量导入'),
  ] },
  { key: 'operations', label: '运营服务', pages: [
    page('/events', '赛事管理'), page('/feedback', '意见反馈', canAccessFeedback), platform('/message-records', '消息记录'),
  ] },
  { key: 'publishing', label: '发布管理', pages: [
    page('/system/website', '官网内容', canAccessWebsite),
    page('/system/website/history', '官网发布记录', canAccessWebsite),
    platform('/system/app-releases', 'iOS 版本发布'), platform('/system/app-releases/android', 'Android 版本发布'),
  ] },
  { key: 'system', label: '系统设置', pages: [
    page('/system/accounts', '管理账号', canManageAccounts), page('/system/organizations', '组织管理', canManageAccounts),
    page('/system/roles', '角色权限', canManageAccounts), platform('/system/catalog', '器械类型'),
    platform('/system/catalog/regions', '行政区划'), platform('/system/machine-navigation', 'App 器械导航'),
    platform('/system/machine-navigation/bluetooth', '蓝牙识别规则'),
    platform('/system/machine-navigation/resistance', '禁调阻力'),
    platform('/system/gym-settings', '门店默认设置'), page('/audit', '审计日志'),
  ] },
  { key: 'shortcuts', label: '快捷入口', pages: [
    { key: '/fitbest/', label: 'FITBEST 训练端', external: true },
    { key: '/hyrox/', label: 'HYROX 训练端', external: true },
    { key: '/btwe/', label: 'BTWE 训练端', external: true },
    { key: '/fitbest/#/staff/warehouse', label: '仓储作业', external: true, assetAllowed: (context?: Catalog) => Boolean(context?.warehouses?.length) },
  ] },
]

export const menuPages = new Map(navigation.flatMap(group => group.pages.map(item => [item.key, item] as const)))
