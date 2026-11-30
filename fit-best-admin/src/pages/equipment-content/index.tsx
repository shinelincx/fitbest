import { useEffect, useState } from 'react'
import axios from 'axios'
import {
  Alert, App, Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Progress, Select, Space, Table, Tabs, Tag, Typography,
} from 'antd'
import http from '@/api/http'

const endpoint = '/admin/system/equipment-content'
const labels = { VOD: '视频点播', SCENIC: '实景视频', COACH: '教练', COURSE: '教练课程' } as const
type Kind = keyof typeof labels

type Segment = { title: string; seconds: number; speedKph: number; inclinePercent: number }
type Content = {
  title: string; description?: string; machineType?: string; mediaId?: string; imageId?: string; imageUrl?: string
  tags?: string[]; sortOrder: number; durationSeconds?: number; referenceKph?: number
  videoId?: string; coachId?: string; segments?: Segment[]
}
type Entry = { id: string; kind: Kind; revision: number; draft: Content; published: Content | null; sourceKey?: string; sourceNote?: string }
type State = { entries: Entry[]; machineTypes: { code: string; label: string }[]; mediaConfigured: boolean }
type ImportResult = { sourceKey: string; status: 'ready' | 'imported' | 'skipped' | 'error'; message: string }

export default function EquipmentContentPage() {
  return <App><ContentManager /></App>
}

function ContentManager() {
  const { message } = App.useApp()
  const [state, setState] = useState<State>({ entries: [], machineTypes: [], mediaConfigured: true })
  const [kind, setKind] = useState<Kind>('VOD')
  const [query, setQuery] = useState('')
  const [machine, setMachine] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [edit, setEdit] = useState<Entry>()
  const [preview, setPreview] = useState<{ title: string; url: string; image: boolean }>()
  const [showImport, setShowImport] = useState(false)

  async function load() {
    setLoading(true)
    try {
      setState(await http.get<State>(endpoint))
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  function create() {
    setEdit({ id: crypto.randomUUID(), kind, revision: 0, published: null,
      draft: { title: '', sortOrder: 0, machineType: kind === 'COACH' ? undefined : 'treadmill',
        referenceKph: kind === 'SCENIC' ? 6 : undefined, segments: [] } })
  }

  async function publication(entry: Entry, published: boolean) {
    try {
      await http.post(`${endpoint}/entries/${entry.id}/publication`, { revision: entry.revision, published })
      message.success(published ? '已发布到仪表' : '已下架')
      await load()
    } catch { /* 请求层显示错误 */ }
  }

  async function openPreview(entry: Entry) {
    try {
      const content = entry.draft
      const image = entry.kind === 'COACH'
      const media = entry.kind === 'COURSE' ? state.entries.find(row => row.id === content.videoId)?.draft.mediaId : content.mediaId
      const id = image ? content.imageId : media
      const url = id ? (await http.get<{ url: string }>(`${endpoint}/media/${id}`)).url : image ? content.imageUrl : null
      if (!url) { message.info('请先上传或关联媒体'); return }
      setPreview({ title: content.title, url, image })
    } catch { /* 请求层显示错误 */ }
  }

  const machineOptions = state.machineTypes.map(type => ({ label: type.label, value: type.code }))
  const rows = state.entries.filter(entry => entry.kind === kind
    && (!machine || kind === 'COACH' || entry.draft.machineType === machine)
    && (!query || `${entry.draft.title} ${entry.sourceKey || ''}`.toLowerCase().includes(query.toLowerCase())))
    .sort((a, b) => b.draft.sortOrder - a.draft.sortOrder || a.draft.title.localeCompare(b.draft.title))

  return <Space orientation="vertical" size="middle" style={{ display: 'flex' }}>
    <Typography.Title level={2} style={{ margin: 0 }}>器械内容</Typography.Title>
    {failed && <Alert type="error" showIcon title="内容加载失败" action={<Button onClick={() => void load()}>重试</Button>} />}
    {!state.mediaConfigured && <Alert type="warning" showIcon title="对象存储尚未配置，上传和媒体预览暂不可用" />}
    <Card>
      <Tabs activeKey={kind} onChange={key => setKind(key as Kind)}
        items={Object.entries(labels).map(([key, label]) => ({ key, label }))} />
      <Space wrap style={{ marginBottom: 16 }}>
        <Input.Search aria-label="搜索内容" placeholder="标题或旧库编号" allowClear value={query} onChange={event => setQuery(event.target.value)} />
        {kind !== 'COACH' && <Select aria-label="按器械筛选" allowClear placeholder="全部器械" style={{ minWidth: 150 }}
          value={machine} onChange={setMachine} options={machineOptions} />}
        <Button type="primary" onClick={create}>新增{labels[kind]}</Button>
        <Button onClick={() => setShowImport(true)}>旧库批量导入</Button>
      </Space>
      <Table<Entry> rowKey="id" dataSource={rows} loading={loading} scroll={{ x: 'max-content' }}
        columns={[
          { title: '名称', render: (_, entry) => <Space orientation="vertical" size={0}>
            <Typography.Text strong>{entry.draft.title}</Typography.Text>
            {entry.sourceKey && <Typography.Text type="secondary">{entry.sourceKey}</Typography.Text>}
          </Space> },
          { title: '器械', render: (_, entry) => machineOptions.find(option => option.value === entry.draft.machineType)?.label ?? '—' },
          { title: '状态', render: (_, entry) => <Tag color={entry.published ? 'green' : 'default'}>{entry.published ? '已发布' : '草稿'}</Tag> },
          { title: '排序', render: (_, entry) => entry.draft.sortOrder },
          { title: '操作', render: (_, entry) => <Space wrap>
            <Button size="small" onClick={() => setEdit(entry)}>编辑</Button>
            <Button size="small" onClick={() => void openPreview(entry)}>预览草稿</Button>
            <Popconfirm title="发布后游客可直接播放。确认发布？" onConfirm={() => publication(entry, true)}>
              <Button size="small">{entry.published ? '发布更新' : '发布'}</Button>
            </Popconfirm>
            {entry.published && <Popconfirm title="确认下架此内容？" onConfirm={() => publication(entry, false)}>
              <Button size="small">下架</Button>
            </Popconfirm>}
          </Space> },
        ]} />
    </Card>
    {edit && <Editor entry={edit} state={state} onClose={() => setEdit(undefined)} onSaved={() => { setEdit(undefined); void load() }} />}
    {preview && <Modal open title={preview.title} footer={null} onCancel={() => setPreview(undefined)} width={800}>
      {preview.image ? <img alt={preview.title} src={preview.url} style={{ maxWidth: '100%' }} />
        : <video controls playsInline preload="metadata" src={preview.url} style={{ width: '100%' }} />}
    </Modal>}
    {showImport && <LegacyImport onClose={() => setShowImport(false)} onImported={() => void load()} />}
  </Space>
}

function Editor({ entry, state, onClose, onSaved }: { entry: Entry; state: State; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp()
  const [form] = Form.useForm<Content>()
  const [uploading, setUploading] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [fileError, setFileError] = useState('')
  const videoKind = entry.kind === 'VOD' || entry.kind === 'SCENIC'
  const imageId = Form.useWatch('imageId', form)
  const mediaId = Form.useWatch('mediaId', form)
  const machine = Form.useWatch('machineType', form)

  async function upload(file: File, field: 'imageId' | 'mediaId') {
    setUploading(0)
    setFileError('')
    try {
      const mime = file.type || (field === 'mediaId' && file.name.toLowerCase().endsWith('.mp4') ? 'video/mp4' : '')
      const intent = await http.post<{ id: string; url: string; contentType: string }>(`${endpoint}/media`,
        { contentType: mime, byteCount: file.size })
      await axios.put(intent.url, file, {
        headers: { 'Content-Type': intent.contentType, 'If-None-Match': '*' },
        onUploadProgress: event => setUploading(Math.round(event.loaded * 100 / file.size)),
      })
      await http.post(`${endpoint}/media/${intent.id}/complete`)
      form.setFieldValue(field, intent.id)
      message.success('媒体已上传')
    } catch {
      setFileError('上传未完成。请检查文件格式、网络及对象存储设置后重试。')
    } finally {
      setUploading(null)
    }
  }

  async function save(values: Content) {
    setSaving(true)
    try {
      await http.put(`${endpoint}/entries/${entry.id}`, { revision: entry.revision, kind: entry.kind, content: values })
      message.success('草稿已保存')
      onSaved()
    } catch { /* 请求层显示错误 */ }
    finally { setSaving(false) }
  }

  return <Modal open title={`${entry.revision ? '编辑' : '新增'}${labels[entry.kind]}`} width={760}
    okText="保存草稿" cancelText="关闭" confirmLoading={saving} okButtonProps={{ disabled: uploading !== null }}
    onOk={() => form.submit()} onCancel={() => { if (uploading === null && !saving) onClose() }}>
    {entry.sourceNote && <Alert title="旧库来源" description={entry.sourceNote} style={{ marginBottom: 12 }} />}
    <Form form={form} layout="vertical" initialValues={entry.draft} onFinish={save}>
      <Form.Item name="title" label="名称" rules={[{ required: true, whitespace: true, max: 200 }]}><Input /></Form.Item>
      <Form.Item name="description" label="简介"><Input.TextArea maxLength={5000} rows={3} /></Form.Item>
      {entry.kind !== 'COACH' && <>
        <Form.Item name="machineType" label="器械类型" rules={[{ required: true }]}>
          <Select options={state.machineTypes.map(type => ({ value: type.code, label: type.label }))} />
        </Form.Item>
        <Form.Item name="tags" label="标签"><Select mode="tags" tokenSeparators={[',', '，']} /></Form.Item>
        <Form.Item name="sortOrder" label="排序权重" extra="权重越大越靠前"><InputNumber precision={0} /></Form.Item>
      </>}
      <Form.Item name="imageUrl" label="封面或头像 HTTPS 地址"><Input type="url" /></Form.Item>
      <Form.Item name="imageId" hidden><Input /></Form.Item>
      <Form.Item label="上传封面或头像" htmlFor="equipment-image-file">
        <input id="equipment-image-file" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading !== null || !state.mediaConfigured}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file, 'imageId') }} />
        {imageId && <Button size="small" type="link" onClick={() => form.setFieldValue('imageId', null)}>移除已上传图片</Button>}
      </Form.Item>
      {videoKind && <>
        <Form.Item name="coachId" label="关联教练">
          <Select allowClear options={state.entries.filter(item => item.kind === 'COACH')
            .map(item => ({ value: item.id, label: item.draft.title }))} />
        </Form.Item>
        <Form.Item name="mediaId" hidden><Input /></Form.Item>
        <Form.Item label="上传 MP4 视频" htmlFor="equipment-video-file">
          <input id="equipment-video-file" type="file" accept=".mp4,video/mp4" disabled={uploading !== null || !state.mediaConfigured}
            onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file, 'mediaId') }} />
          {mediaId && <Tag color="green">视频已关联</Tag>}
        </Form.Item>
        <Form.Item name="durationSeconds" label="视频时长（秒）"><InputNumber min={1} max={21600} precision={0} /></Form.Item>
      </>}
      {entry.kind === 'SCENIC' && <Form.Item name="referenceKph" label="实景标定速度（km/h）" rules={[{ required: true }]}
        extra="模拟速度等于标定速度时，视频按原速播放。"><InputNumber min={0.5} max={25} step={0.5} /></Form.Item>}
      {entry.kind === 'COURSE' && <>
        <Form.Item name="videoId" label="引用点播视频" rules={[{ required: true }]}>
          <Select showSearch={{ optionFilterProp: 'label' }} options={state.entries.filter(item => item.kind === 'VOD' && (!machine || item.draft.machineType === machine))
            .map(item => ({ value: item.id, label: item.draft.title }))} />
        </Form.Item>
        <Form.Item name="coachId" label="教练" rules={[{ required: true }]}>
          <Select showSearch={{ optionFilterProp: 'label' }} options={state.entries.filter(item => item.kind === 'COACH')
            .map(item => ({ value: item.id, label: item.draft.title }))} />
        </Form.Item>
        <Typography.Title level={5}>课程分段</Typography.Title>
        <Form.List name="segments">
          {(fields, { add, remove, move }) => <>
            {fields.map((field, index) => <Card key={field.key} size="small" title={`分段 ${index + 1}`} style={{ marginBottom: 10 }}>
              <Form.Item name={[field.name, 'title']} label="分段名称" rules={[{ required: true }]}><Input /></Form.Item>
              <Space wrap align="start">
                <Form.Item name={[field.name, 'seconds']} label="时长（秒）" rules={[{ required: true }]}><InputNumber min={1} precision={0} /></Form.Item>
                <Form.Item name={[field.name, 'speedKph']} label="速度（km/h）" rules={[{ required: true }]}><InputNumber min={0} max={25} /></Form.Item>
                <Form.Item name={[field.name, 'inclinePercent']} label="坡度（%）" rules={[{ required: true }]}><InputNumber min={-10} max={30} /></Form.Item>
              </Space>
              <Space>
                <Button size="small" disabled={index === 0} onClick={() => move(index, index - 1)}>上移</Button>
                <Button size="small" onClick={() => remove(field.name)}>移除分段</Button>
              </Space>
            </Card>)}
            <Button onClick={() => add({ title: '', seconds: 60, speedKph: 5, inclinePercent: 0 })}>新增分段</Button>
          </>}
        </Form.List>
      </>}
    </Form>
    {uploading !== null && <Progress percent={uploading} status="active" />}
    {fileError && <Alert type="error" showIcon title={fileError} />}
  </Modal>
}

function LegacyImport({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const { message } = App.useApp()
  const [rows, setRows] = useState<unknown[]>()
  const [result, setResult] = useState<ImportResult[]>([])
  const [working, setWorking] = useState(false)
  const [locked, setLocked] = useState(false)

  async function run(batch: unknown[], preview: boolean) {
    setWorking(true)
    try {
      const results = await http.post<ImportResult[]>(`${endpoint}/legacy-import`, { rows: batch, preview })
      setResult(results)
      setLocked(!preview)
      if (!preview) onImported()
    } catch {
      setLocked(true)
    } finally { setWorking(false) }
  }

  async function select(file: File) {
    setRows(undefined)
    setResult([])
    setLocked(true)
    try {
      if (file.size > 2 * 1024 * 1024) throw Error('too large')
      const data = JSON.parse(await file.text()) as { rows?: unknown[] }
      if (!Array.isArray(data.rows) || !data.rows.length) throw Error('missing rows')
      const input = data.rows.map((item) => {
        if (typeof item !== 'object' || item === null) return null
        const { id, kind, sourceKey, sourceNote, content } = item as Record<string, unknown>
        return { id, kind, sourceKey, sourceNote, content }
      })
      setRows(input)
      await run(input, true)
    } catch { message.error('请选择通过迁移工具生成的 JSON 清单') }
  }

  return <Modal open title="旧库批量导入" okText="导入草稿" cancelText="关闭" onCancel={() => { if (!working) onClose() }}
    onOk={() => { if (rows) void run(rows, false) }} confirmLoading={working}
    okButtonProps={{ disabled: !rows || locked || !result.some(row => row.status === 'ready') }} width={760}>
    <Typography.Paragraph>先使用迁移工具复制旧视频，选择生成的 JSON 清单预览。已导入的记录会跳过。</Typography.Paragraph>
    <input aria-label="批量导入清单" type="file" accept=".json,application/json" disabled={working}
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void select(file) }} />
    <Table<ImportResult> style={{ marginTop: 16 }} size="small" loading={working} dataSource={result}
      rowKey={(row) => `${row.sourceKey}-${result.indexOf(row)}`}
      columns={[{ title: '旧库记录', dataIndex: 'sourceKey' },
        { title: '状态', render: (_, row) => ({ ready: '待导入', imported: '已导入', skipped: '已存在', error: '失败' })[row.status] },
        { title: '详情', dataIndex: 'message' }]} />
  </Modal>
}
