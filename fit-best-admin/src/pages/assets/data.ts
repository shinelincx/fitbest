import http from '@/api/http'

export type Fields = Record<string, string>
export interface Row {
  id: string
  target?: string
  member?: string
  name: string
  machine_id: string
  model_id: string
  org_id: string
  factory_id: string
  dealer_id: string
  gym_id: string
  serial_no: string
  stage: string
  status: string
  model: string
  warehouse_name?: string
  gym_name?: string
  dealer_name?: string
  production_date?: string
  batch?: string
  type: string
  frequency: string
  machine_type?: string
  prefix?: string
  template?: string
  digits?: number
  warranty_months?: number
  parameters?: Fields
  attachments?: string[]
  code?: string
  qr: string
  channel?: boolean
  store?: boolean
  kind: string
  description: string
  technician: string
  technician_name?: string
  warranty?: string
  checklist: Item[]
  region?: string
  tier?: string
  qualification?: string
  credit_limit?: number
  term_days?: number
  over_limit?: boolean | null
  overdue?: boolean | null
  risk_date?: string
  risk_source?: string
  sku?: string
  stock?: number
  days?: number
  runs?: number
  minutes?: number
  service?: boolean
  dispatcher?: boolean
  items?: Item[]
  media?: string[]
  completion?: Record<string, unknown>
  quantity?: number
  position?: string
  work_id?: string
  created_at?: string
  action?: string
  detail?: Record<string, unknown>
  movement_id?: string
  inbound_date?: string
  outbound_date?: string
  sale_date?: string
  received_date?: string
  installed_date?: string
  booked_date?: string
  warranty_end?: string
  enabled_date?: string
  area?: string
  responsible?: string
  meter_count?: number
  meter_minutes?: number
  admin_id?: string
  warehouse_id?: string
  resume_after_repair?: boolean
}
export interface Item {
  name: string
  required: boolean
  photo: boolean
}
export interface Catalog {
  actor: string
  manufacturer: boolean
  producer: boolean
  factories: Row[]
  models: Row[]
  warehouses: Row[]
  dealers: Row[]
  staff: Row[]
  accounts: Row[]
  stores: Row[]
  plans: Row[]
  parts: Row[]
  warehouseStaff: Row[]
  grants?: Row[]
}
export interface Detail {
  unit: Row
  warranty: string
  qr: string
  access: { store: boolean; channel: boolean }
  work: Row[]
  events: Row[]
  parts: Row[]
  exchanges?: { id: string; closed_date: string; related_sn: string; original: boolean }[]
}
export const api = {
  context: (signal?: AbortSignal) => http.get<Catalog>('/admin/assets/context', { signal, showErrorToast: false }),
  units: (search: string, page: number) =>
    http.get<Row[]>('/admin/assets/units', { params: { search, page } }),
  work: () => http.get<Row[]>('/admin/assets/work'),
  lookup: (code: string) => http.get<Detail>('/admin/assets/lookup', { params: { code } }),
  action: (action: string, key: string, data: Record<string, unknown>) =>
    http.post<unknown>('/admin/assets/actions/' + action, data, { headers: { 'Idempotency-Key': key } }),
  upload: async (file: File, key: string, context: { model?: string; sn?: string }) => {
    const body = new FormData()
    body.append('file', file)
    return (
      await http.post<{ id: string }>('/admin/assets/media', body, {
        params: { key, ...context },
        timeout: 90000,
      })
    ).id
  },
  download: async (id: string) => {
    const blob = await http.get<Blob>('/admin/assets/media/' + id, { responseType: 'blob' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = id + '.' + (blob.type.split('/')[1] || 'bin')
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 60000)
  },
}
export const stages: Record<string, string> = {
  coded: '已赋码',
  voided: '赋码已作废',
  stored: '在库',
  shipped: '待渠道签收',
  rejected: '待退回仓库',
  received: '已签收',
  installed: '待门店建账',
  booked: '待启用',
  enabled: '已启用',
  legacy: '存量器械',
  returned: '已退回',
}
export const statuses: Record<string, string> = {
  open: '待派单',
  assigned: '已派单',
  waiting: '待料',
  review: '待门店验收',
  closed: '已关闭',
}
export const titles: Record<string, string> = {
  model: '型号规格与编码',
  modelSpecs: '编辑型号规格与附件',
  modelSerial: '编辑 SN 编码规则',
  dealerProfile: '维护渠道商档案',
  dealerCredit: '编辑渠道授信与账期',
  staffGrant: '设置人员授权',
  storeGrant: '设置交付门店',
  warehouse: '维护仓库',
  dealer: '渠道商档案',
  grant: '人员与门店授权',
  mint: '批量赋码',
  voidCode: '作废此 SN',
  adopt: '存量器械补档',
  inbound: '成品入库',
  sale: '销售出库',
  returnStock: '拒收退回入库',
  receive: '渠道签收',
  reject: '拒收',
  install: '安装验收',
  sendBack: '退回安装待办',
  book: '门店建账',
  enable: '部署启用',
  meter: '登记表计',
  plan: '维护保养计划',
  maintenance: '巡检保养',
  repair: '故障报修',
  return: '售后退换',
  assign: '派单 / 改派',
  complete: '提交完工',
  accept: '验收关闭',
  rework: '退回维修',
  part: '配件流水',
  restore: '确认恢复训练',
  waiting: '待料',
}
export function label(r: Row) {
  return r.name || r.serial_no || r.id
}
export function unq(rows: Row[]) {
  return [...new Map(rows.map((r) => [r.id, r])).values()]
}
export function localDay() {
  const day = new Date()
  return new Date(day.getTime() - day.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export function msg(e: unknown) {
  return (
    (e as { response?: { data?: { message?: string } } })?.response?.data?.message ||
    (e instanceof Error ? e.message : '操作失败')
  )
}
