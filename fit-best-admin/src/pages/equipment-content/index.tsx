import { useEffect, useState } from 'react'
import axios from 'axios'
import {
  Alert, App, Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Progress, Select, Space, Table, Tag, Typography,
} from 'antd'
import http from '@/api/http'
import AdminFilePicker from '@/components/AdminFilePicker'

const endpoint = '/admin/system/equipment-content'
const labels = { VOD: '视频点播', SCENIC: '实景视频', COACH: '教练', PROGRAM: '训练程序' } as const
type Kind = keyof typeof labels

type Segment = { title: string; seconds: number; speedKph?: number; inclinePercent?: number; targets?: Record<string, number> }
type SegmentField = { key: string; label: string; min: number; max: number; precision?: number | null; defaultValue?: number | null }
type Content = {
  title: string; description?: string; machineType?: string; mediaId?: string; imageId?: string
  tags?: string[]; sortOrder: number; durationSeconds?: number; referenceKph?: number
  coachId?: string; segments?: Segment[]
}
type Entry = { id: string; kind: Kind; revision: number; draft: Content; published: Content | null; sourceKey?: string; sourceNote?: string }
type State = { entries: Entry[]; machineTypes: { code: string; label: string; segmentFields: SegmentField[] }[]; mediaConfigured?: boolean }
type Preview = { id: string; title: string; url: string; image: boolean; failed?: boolean }
  | { title: string; program: Content }
type ImportResult = { sourceKey: string; status: 'ready' | 'imported' | 'skipped' | 'error'; message: string }

function programSeconds(segments?: Segment[]) {
  return segments?.reduce((total, segment) => total + (segment?.seconds ?? 0), 0) ?? 0
}

export default function EquipmentContentPage({ view = 'VOD' }: { view?: Kind | 'import' }) {
  return <App>{view === 'import' ? <LegacyImport /> : <ContentManager kind={view} />}</App>
}

function ContentManager({ kind }: { kind: Kind }) {
  const { message } = App.useApp()
  const [state, setState] = useState<State>({ entries: [], machineTypes: [] })
  const [query, setQuery] = useState('')
  const [machine, setMachine] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [edit, setEdit] = useState<Entry>()
  const [preview, setPreview] = useState<Preview>()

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
    const machineType = kind === 'COACH' ? undefined : machine ?? 'treadmill'
    setEdit({ id: crypto.randomUUID(), kind, revision: 0, published: null,
      draft: { title: '', sortOrder: 0, machineType,
        referenceKph: kind === 'SCENIC' && machineType === 'treadmill' ? 6 : undefined, segments: [] } })
  }

  async function publication(entry: Entry, published: boolean) {
    try {
      await http.post(`${endpoint}/entries/${entry.id}/publication`, { revision: entry.revision, published })
      message.success(published ? '已发布到仪表' : '已下架')
      await load()
    } catch { /* 请求层显示错误 */ }
  }

  async function loadPreview(id: string, title: string, image: boolean) {
    try {
      const { url } = await http.get<{ url: string }>(`${endpoint}/media/${id}`)
      setPreview({ id, title, url, image })
    } catch { /* 请求层显示错误 */ }
  }

  function openPreview(entry: Entry) {
    if (entry.kind === 'PROGRAM') {
      setPreview({ title: entry.draft.title, program: entry.draft })
      return
    }
    const image = entry.kind === 'COACH'
    const id = image ? entry.draft.imageId : entry.draft.mediaId
    if (!id) { message.info('请先上传媒体'); return }
    void loadPreview(id, entry.draft.title, image)
  }

  const machineOptions = state.machineTypes.map(type => ({ label: type.label, value: type.code }))
  const rows = state.entries.filter(entry => entry.kind === kind
    && (!machine || kind === 'COACH' || entry.draft.machineType === machine)
    && (!query || `${entry.draft.title} ${entry.sourceKey || ''}`.toLowerCase().includes(query.toLowerCase())))
    .sort((a, b) => b.draft.sortOrder - a.draft.sortOrder || a.draft.title.localeCompare(b.draft.title))

  return <Space orientation="vertical" size="middle" style={{ display: 'flex' }}>
    {failed && <Alert type="error" showIcon title="内容加载失败" action={<Button onClick={() => void load()}>重试</Button>} />}
    {kind !== 'PROGRAM' && state.mediaConfigured === false && <Alert type="warning" showIcon title="阿里云 OSS 尚未配置"
      description="当前服务未读取到完整的 OSS 配置。更新部署配置后可重新检测。"
      action={<Button loading={loading} onClick={() => void load()}>重新检测</Button>} />}
    <Card>
      <div className="admin-filters">
        <div className="admin-filter-field"><label htmlFor="equipment-keyword">关键词</label>
          <Input.Search id="equipment-keyword" aria-label="搜索内容" placeholder="标题或旧库编号" allowClear value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        {kind !== 'COACH' && <div className="admin-filter-field"><label htmlFor="equipment-machine">器械</label>
          <Select id="equipment-machine" aria-label="按器械筛选" allowClear placeholder="全部器械" style={{ width: 150 }}
            value={machine} onChange={setMachine} options={machineOptions} />
        </div>}
        <div className="admin-filter-actions">
          <Button type="primary" disabled={state.mediaConfigured === undefined} onClick={create}>新增{labels[kind]}</Button>
        </div>
      </div>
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
            <Button size="small" disabled={entry.kind !== 'PROGRAM' && !state.mediaConfigured} onClick={() => openPreview(entry)}>预览草稿</Button>
            <Popconfirm title={entry.kind === 'PROGRAM' ? '发布后游客可开始此训练程序。确认发布？' : '发布后游客可直接播放。确认发布？'}
              onConfirm={() => publication(entry, true)}>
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
      {'program' in preview ? <ProgramPreview content={preview.program}
        fields={state.machineTypes.find(type => type.code === preview.program.machineType)?.segmentFields ?? []} />
        : preview.failed ? <Alert type="error" showIcon title="媒体预览加载失败"
        action={<Button onClick={() => void loadPreview(preview.id, preview.title, preview.image)}>重试预览</Button>} />
        : preview.image ? <img alt={preview.title} src={preview.url} style={{ maxWidth: '100%' }}
          onError={() => setPreview({ ...preview, failed: true })} />
          : <video controls playsInline preload="metadata" src={preview.url} style={{ width: '100%' }}
            onError={() => setPreview({ ...preview, failed: true })} />}
    </Modal>}
  </Space>
}

function ProgramPreview({ content, fields }: { content: Content; fields: SegmentField[] }) {
  return <>
    {content.description && <Typography.Paragraph>{content.description}</Typography.Paragraph>}
    <Typography.Paragraph>总时长 {programSeconds(content.segments)} 秒</Typography.Paragraph>
    {content.segments?.length ? <ol>
      {content.segments.map((segment, index) => <li key={index}>
        <Typography.Text strong>{segment.title}</Typography.Text> · {segment.seconds} 秒
        {fields.map(field => {
          const value = field.key === 'speedKph' ? segment.speedKph
            : field.key === 'inclinePercent' ? segment.inclinePercent : segment.targets?.[field.key]
          return value == null ? null : <div key={field.key}>{field.label} {value}</div>
        })}
      </li>)}
    </ol> : <Typography.Text type="secondary">暂无训练分段</Typography.Text>}
  </>
}

function Editor({ entry, state, onClose, onSaved }: { entry: Entry; state: State; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp()
  const [form] = Form.useForm<Content>()
  const [uploading, setUploading] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [fileError, setFileError] = useState('')
  const program = entry.kind === 'PROGRAM'
  const videoKind = entry.kind === 'VOD' || entry.kind === 'SCENIC'
  const imageId = Form.useWatch('imageId', form)
  const mediaId = Form.useWatch('mediaId', form)
  const imageUrl = useThumbnailUrl(imageId)
  const videoUrl = useThumbnailUrl(mediaId)
  const [mediaPreview, setMediaPreview] = useState<{ title: string; url: string; image: boolean }>()
  const machineType = Form.useWatch('machineType', form) ?? entry.draft.machineType
  const segmentsInForm = Form.useWatch('segments', form)
  const treadmill = machineType === 'treadmill'
  const segmentFields = state.machineTypes.find(type => type.code === machineType)?.segmentFields ?? []

  async function upload(file: File, field: 'imageId' | 'mediaId', mime: string) {
    setUploading(0)
    setFileError('')
    let failureMessage = '无法获取 OSS 上传授权。请检查文件格式和大小后重试。'
    try {
      const intent = await http.post<{ id: string; url: string; headers: Record<string, string> }>(`${endpoint}/media`,
        { contentType: mime, byteCount: file.size })
      failureMessage = '文件未传到 OSS。请检查网络和上传权限后重试。'
      await axios.put(intent.url, file, {
        headers: intent.headers,
        onUploadProgress: event => setUploading(Math.round(event.loaded * 100 / file.size)),
      })
      failureMessage = '文件已传到 OSS，但服务校验未完成。请重新上传。'
      await http.post(`${endpoint}/media/${intent.id}/complete`)
      form.setFieldValue(field, intent.id)
      message.success('媒体已上传')
    } catch {
      setFileError(failureMessage)
    } finally {
      setUploading(null)
    }
  }

  function mediaField(field: 'imageId' | 'mediaId', label: string) {
    const image = field === 'imageId'
    const id = image ? imageId : mediaId
    const url = image ? imageUrl : videoUrl
    const subject = image ? '图片' : '视频'
    const inputId = 'equipment-' + field
    return <>
      <Form.Item name={field} hidden><Input /></Form.Item>
      <Form.Item label={label} htmlFor={inputId}>
        <AdminFilePicker id={inputId} kind={image ? 'image' : 'video'} label={label}
          disabled={uploading !== null || saving || !state.mediaConfigured}
          onSelect={(file, mime) => void upload(file, field, mime)}
          attachment={id ? {
            url, previewLabel: '查看' + subject, removeLabel: '删除' + subject,
            removeDisabled: uploading !== null || saving,
            onPreview: () => {
              void http.get<{ url: string }>(endpoint + '/media/' + id).then(result => {
                setMediaPreview({ title: subject + '预览', url: result.url, image })
              }).catch(() => {})
            },
            onRemove: () => form.setFieldValue(field, null),
          } : undefined} />
      </Form.Item>
    </>
  }

  async function save(values: Content) {
    setSaving(true)
    try {
      const segments = values.segments?.map(({ title, seconds, speedKph, inclinePercent, targets }) => {
        if (treadmill) return { title, seconds, speedKph, inclinePercent }
        const validTargets = segmentFields.flatMap(({ key }) => {
          const value = targets?.[key]
          return value == null ? [] : [[key, value] as const]
        })
        return { title, seconds, targets: Object.fromEntries(validTargets) }
      })
      const content = { ...values, segments, referenceKph: treadmill ? values.referenceKph : undefined }
      await http.put(`${endpoint}/entries/${entry.id}`, { revision: entry.revision, kind: entry.kind, content })
      message.success('草稿已保存')
      onSaved()
    } catch { /* 请求层显示错误 */ }
    finally { setSaving(false) }
  }

  return <><Modal open title={`${entry.revision ? '编辑' : '新增'}${labels[entry.kind]}`} width={760}
    okText="保存草稿" cancelText="关闭" confirmLoading={saving} okButtonProps={{ disabled: uploading !== null }}
    onOk={() => form.submit()} onCancel={() => { if (uploading === null && !saving) onClose() }}>
    {entry.sourceNote && <Alert title="旧库来源" description={entry.sourceNote} style={{ marginBottom: 12 }} />}
    <Form form={form} layout="vertical" initialValues={entry.draft} onFinish={save}>
      <Form.Item name="title" label="名称" rules={[{ required: true, whitespace: true, max: 200 }]}><Input /></Form.Item>
      <Form.Item name="description" label="简介"><Input.TextArea maxLength={5000} rows={3} /></Form.Item>
      {entry.kind !== 'COACH' && <>
        <Form.Item name="machineType" label="器械类型" rules={[{ required: true }]}>
          <Select virtual={false} getPopupContainer={trigger => trigger.parentElement ?? document.body}
            options={state.machineTypes.map(type => ({ value: type.code, label: type.label }))}
            onChange={code => {
              if (entry.kind === 'SCENIC' && code === 'treadmill' && form.getFieldValue('referenceKph') == null) {
                form.setFieldValue('referenceKph', 6)
              }
            }} />
        </Form.Item>
        <Form.Item name="tags" label="标签"><Select mode="tags" tokenSeparators={[',', '，']} /></Form.Item>
        <Form.Item name="sortOrder" label="排序权重" extra="权重越大越靠前"><InputNumber precision={0} /></Form.Item>
      </>}
      {!program && mediaField('imageId', videoKind ? '上传视频封面' : '上传教练头像')}
      {videoKind && <>
        <Form.Item name="coachId" label="关联教练">
          <Select allowClear showSearch={{ optionFilterProp: 'label' }}
            options={state.entries.filter(item => item.kind === 'COACH').map(item => ({ value: item.id, label: item.draft.title }))} />
        </Form.Item>
        {mediaField('mediaId', '上传 MP4 视频')}
        <Form.Item name="durationSeconds" label="视频时长（秒）"><InputNumber min={1} max={21600} precision={0} /></Form.Item>
      </>}
      {entry.kind === 'SCENIC' && treadmill && <Form.Item name="referenceKph" label="实景标定速度（km/h）" rules={[{ required: true }]}
        extra="模拟速度等于标定速度时，视频按原速播放。"><InputNumber min={0.5} max={25} step={0.5} /></Form.Item>}
      {(videoKind || program) && <>
        <Typography.Title level={5}>{program ? '训练分段' : '视频分段'}</Typography.Title>
        {program && <Typography.Paragraph>总时长 {programSeconds(segmentsInForm ?? entry.draft.segments)} 秒</Typography.Paragraph>}
        <Form.List name="segments">
          {(fields, { add, remove, move }) => <>
            {fields.map((field, index) => <Card key={field.key} size="small" title={`分段 ${index + 1}`} style={{ marginBottom: 10 }}>
              <Form.Item name={[field.name, 'title']} label="分段名称" rules={[{ required: true, whitespace: true, max: 120 }]}><Input /></Form.Item>
              <Space wrap align="start">
                <Form.Item name={[field.name, 'seconds']} label="时长（秒）" rules={[{ required: true }]}><InputNumber min={1} max={21600} precision={0} /></Form.Item>
                {segmentFields.map(metric => <Form.Item key={metric.key}
                  name={treadmill ? [field.name, metric.key] : [field.name, 'targets', metric.key]}
                  label={metric.label} rules={metric.defaultValue == null ? undefined : [{ required: true }]}>
                  <InputNumber min={metric.min} max={metric.max} precision={metric.precision ?? undefined}
                    placeholder={metric.defaultValue == null ? '选填' : undefined} />
                </Form.Item>)}
              </Space>
              <Space>
                <Button size="small" disabled={index === 0} onClick={() => move(index, index - 1)}>上移</Button>
                <Button size="small" onClick={() => remove(field.name)}>移除分段</Button>
              </Space>
            </Card>)}
            <Button disabled={fields.length >= 200} onClick={() => add({ title: '', seconds: 60, ...(treadmill
              ? Object.fromEntries(segmentFields.map(field => [field.key, field.defaultValue]))
              : { targets: {} }) })}>新增分段</Button>
          </>}
        </Form.List>
      </>}
    </Form>
    {uploading !== null && <Progress percent={uploading} status="active" />}
    {fileError && <Alert type="error" showIcon title={fileError} />}
  </Modal>
  {mediaPreview && <Modal open title={mediaPreview.title} footer={null} onCancel={() => setMediaPreview(undefined)} width={800}>
    {mediaPreview.image
      ? <img className="admin-media-preview" src={mediaPreview.url} alt={mediaPreview.title} />
      : <video className="admin-media-preview" aria-label={mediaPreview.title} src={mediaPreview.url} controls playsInline />}
  </Modal>}
  </>
}

function useThumbnailUrl(id?: string | null) {
  const [media, setMedia] = useState<{ id: string; url: string }>()
  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    void http.get<{ url: string }>(endpoint + '/media/' + id, { signal: controller.signal, showErrorToast: false }).then(result => {
      if (!controller.signal.aborted) setMedia({ id, url: result.url })
    }).catch(() => {})
    return () => controller.abort()
  }, [id])
  return media?.id === id ? media?.url : undefined
}

function LegacyImport() {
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

  return <Card>
    <Typography.Paragraph>先使用迁移工具复制旧视频，选择生成的 JSON 清单预览。已导入的记录会跳过。</Typography.Paragraph>
    <input aria-label="批量导入清单" type="file" accept=".json,application/json" disabled={working}
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void select(file) }} />
    <Table<ImportResult> style={{ marginTop: 16 }} size="small" loading={working} dataSource={result}
      rowKey={(row) => `${row.sourceKey}-${result.indexOf(row)}`}
      columns={[{ title: '旧库记录', dataIndex: 'sourceKey' },
        { title: '状态', render: (_, row) => ({ ready: '待导入', imported: '已导入', skipped: '已存在', error: '失败' })[row.status] },
        { title: '详情', dataIndex: 'message' }]} />
    <Button type="primary" style={{ marginTop: 16 }} loading={working}
      disabled={!rows || locked || !result.some(row => row.status === 'ready')}
      onClick={() => { if (rows) void run(rows, false) }}>导入草稿</Button>
  </Card>
}
