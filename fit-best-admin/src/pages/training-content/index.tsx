import { useEffect, useMemo, useState } from 'react'
import { App, Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Tag, Typography } from 'antd'
import http from '@/api/http'
import { EXDB } from '../../../../fit-best-trainer/src/openfit/upstream/frontend/src/lib/exercises-data.js'
import taxonomy from '../../../../fitbest-server/src/main/resources/platform-training-builtin.json'
import names from '../../../../fit-best-trainer/src/openfit/upstream/frontend/src/exercise-names/zh.js'

type Kind = 'plan' | 'exercise'
type Target = { id?: string; sets: number; reps?: number; kg: number; seconds?: number }
type Block = { name: string; days: number[]; exercises: Target[] }
type Draft = { name: string; description?: string; blocks?: Block[]; bodyPart?: string; equipment?: string; primaryMuscle?: string }
type Entry = { id: string; revision: number; draft: Draft; published: Draft | null; active: boolean }
type Option = { value: string; label: string }

const base = '/admin/system/training-content'
const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const dayOptions = [1, 2, 3, 4, 5, 6, 0].map(value => ({ value, label: days[value] }))
const partNames: Record<string, string> = {
  back: '背部', cardio: '有氧', chest: '胸部', 'full body': '全身', 'lower arms': '前臂',
  'lower legs': '小腿', neck: '颈部', shoulders: '肩部', 'upper arms': '上臂', 'upper legs': '大腿', waist: '腰腹',
}
const equipmentNames: Record<string, string> = {
  'body weight': '自重', barbell: '杠铃', dumbbell: '哑铃', kettlebell: '壶铃', cable: '绳索',
  'leverage machine': '固定器械', 'smith machine': '史密斯机', 'resistance band': '阻力带', band: '弹力带',
  'weight plate': '杠铃片', 'stationary bike': '健身车', 'elliptical machine': '椭圆机',
}
const equipment = (value = '') => equipmentNames[value] || value
const part = (value = '') => partNames[value] || value
const options = (values: string[], label: (value: string) => string) =>
  [...new Set(values)].sort().map(value => ({ value, label: label(value) }))
const partOptions = options(EXDB.map(exercise => exercise.bp), part)
const equipmentOptions = options(EXDB.map(exercise => exercise.eq), equipment)
const originals = new Map(EXDB.map(exercise => [exercise.id, exercise]))
const builtins: Entry[] = EXDB.map(exercise => ({
  id: exercise.id,
  revision: 0,
  draft: { name: names[exercise.id] || exercise.n, bodyPart: exercise.bp, equipment: exercise.eq },
  published: null,
  active: false,
}))
const muscleNames: Record<string, string> = {
  trapezius: '斜方肌', deltoids: '三角肌', chest: '胸肌', 'upper-back': '背阔肌与上背', serratus: '前锯肌',
  biceps: '肱二头肌', triceps: '肱三头肌', forearm: '前臂', abs: '腹肌', obliques: '腹斜肌',
  'lower-back': '下背', gluteal: '臀肌', quadriceps: '股四头肌', hamstring: '腘绳肌', adductors: '内收肌',
  'hip-flexors': '髋屈肌', calves: '小腿肌群', tibialis: '胫骨前肌',
}
const muscleOptions = taxonomy.muscles.map(value => ({ value, label: muscleNames[value] || value }))
const targetDefaults = { sets: 3, reps: 10, kg: 0 }
const blockDefaults = { name: '', days: [], exercises: [{ ...targetDefaults }] }
const required = [{ required: true, message: '请填写此项' }]

function PlanFields({ exerciseOptions }: { exerciseOptions: Option[] }) {
  return <Form.List name="blocks">
    {(blocks, blockActions) => <>
      {blocks.map((block, index) => <Card key={block.key} size="small" title={`训练模板 ${index + 1}`}
        style={{ marginBottom: 12 }}
        extra={<Button danger type="text" disabled={blocks.length === 1} onClick={() => blockActions.remove(block.name)}>移除模板</Button>}>
        <Form.Item label="模板名称" name={[block.name, 'name']} rules={required}>
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item label="每周训练日" name={[block.name, 'days']} extra="留空时只添加训练模板，由用户安排日期。">
          <Select mode="multiple" options={dayOptions} placeholder="选择星期" />
        </Form.Item>
        <Form.List name={[block.name, 'exercises']}>
          {(exercises, actions) => <>
            {exercises.map((item, position) => <div key={item.key} style={{ marginBottom: 12, paddingBottom: 10, borderBottom: '1px solid var(--ant-color-border-secondary, #eee)' }}>
              <Form.Item label={`动作 ${position + 1}`} name={[item.name, 'id']} rules={required}>
                <Select showSearch={{ optionFilterProp: 'label' }} options={exerciseOptions} placeholder="搜索名称或动作编号" />
              </Form.Item>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(104px,1fr))', gap: 8 }}>
                <Form.Item name={[item.name, 'sets']} label="组数" rules={required}><InputNumber min={1} max={30} precision={0} style={{ width: '100%' }} /></Form.Item>
                <Form.Item name={[item.name, 'reps']} label="次数"><InputNumber min={1} max={1000} precision={0} style={{ width: '100%' }} /></Form.Item>
                <Form.Item name={[item.name, 'kg']} label="重量（kg）"><InputNumber min={0} max={3000} style={{ width: '100%' }} /></Form.Item>
                <Form.Item name={[item.name, 'seconds']} label="时长（秒）" tooltip="填写时长时采用计时组。">
                  <InputNumber min={1} max={14400} precision={0} style={{ width: '100%' }} />
                </Form.Item>
              </div>
              <Space wrap>
                <Button size="small" disabled={position === 0} onClick={() => actions.move(position, position - 1)}>上移</Button>
                <Button size="small" disabled={position === exercises.length - 1} onClick={() => actions.move(position, position + 1)}>下移</Button>
                <Button size="small" danger disabled={exercises.length === 1} onClick={() => actions.remove(item.name)}>移除动作</Button>
              </Space>
            </div>)}
            <Button type="dashed" onClick={() => actions.add({ ...targetDefaults })} disabled={exercises.length >= 40}>添加动作</Button>
          </>}
        </Form.List>
      </Card>)}
      <Button type="dashed" onClick={() => blockActions.add(structuredClone(blockDefaults))} disabled={blocks.length >= 16}>添加训练模板</Button>
    </>}
  </Form.List>
}

export default function PlatformTrainingContent({ kind }: { kind: Kind }) {
  return <App><TrainingContent kind={kind} /></App>
}

function TrainingContent({ kind }: { kind: Kind }) {
  const plans = kind === 'plan'
  const label = plans ? '计划' : '动作'
  const { message } = App.useApp()
  const [form] = Form.useForm<Draft>()
  const [entries, setEntries] = useState<Entry[]>([])
  const [exerciseEntries, setExerciseEntries] = useState<Entry[]>([])
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [working, setWorking] = useState(false)
  const [editor, setEditor] = useState<Entry | null>(null)
  const [page, setPage] = useState(1)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const request = { signal: controller.signal }
    setLoading(true)
    setLoadError(false)
    Promise.all([
      http.get<Entry[]>(`${base}/${kind}`, request),
      plans ? http.get<Entry[]>(`${base}/exercise`, request) : Promise.resolve([]),
    ]).then(([current, exerciseList]) => {
      setEntries(current)
      setExerciseEntries(exerciseList)
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [kind, plans, reload])

  const merged = useMemo(() => {
    const byId = new Map(entries.map(item => [item.id, item]))
    return plans ? entries : [
      ...entries.filter(item => !originals.has(item.id)),
      ...builtins.map(item => byId.get(item.id) || item),
    ]
  }, [plans, entries])

  const exerciseOptions = useMemo(() => {
    if (!plans) return []
    const overrides = new Map(exerciseEntries.map(item => [item.id, item]))
    return [
      ...exerciseEntries.filter(item => !originals.has(item.id)).map(item => ({
        value: item.id, label: `${item.published?.name || item.draft.name}${item.active ? '' : '（未发布）'}`,
      })),
      ...builtins.map(item => ({
        value: item.id,
        label: [overrides.get(item.id)?.active ? overrides.get(item.id)?.published?.name : item.draft.name, originals.get(item.id)?.n, item.id].filter(Boolean).join(' · '),
      })),
    ]
  }, [plans, exerciseEntries])

  const statusOf = (item: Entry) => !item.revision ? '内置' : item.active
    ? (JSON.stringify(item.draft) === JSON.stringify(item.published) ? '已发布' : '已发布 · 有草稿')
    : item.published ? '已下架' : '草稿'

  const query = search.trim().toLowerCase()
  const filtered = merged.filter(item => {
    return (!status || statusOf(item).startsWith(status)) &&
      (!query || [item.draft.name, item.published?.name, names[item.id], originals.get(item.id)?.n, item.id,
        part(item.draft.bodyPart), equipment(item.draft.equipment)].some(value => value?.toLowerCase().includes(query)))
  })
  const replace = (item: Entry) => setEntries(current => [item, ...current.filter(row => row.id !== item.id)])
  const open = (item?: Entry) => {
    const initial: Draft = plans ? { name: '', blocks: [structuredClone(blockDefaults)] }
      : { name: '', bodyPart: 'full body', equipment: 'body weight' }
    const id = plans ? crypto.randomUUID() : 'official-' + crypto.randomUUID()
    setEditor(item || { id, revision: 0, active: false, published: null, draft: initial })
  }

  async function save(values: Draft) {
    if (!editor || working) return
    setWorking(true)
    try {
      const entry = await http.put<Entry>(`${base}/${kind}/${editor.id}`, { revision: editor.revision, data: values })
      replace(entry)
      setEditor(null)
      message.success('草稿已保存')
    } catch { /* 请求错误由 API 客户端提示 */ }
    finally { setWorking(false) }
  }

  async function publish(item: Entry, active: boolean) {
    if (working) return
    setWorking(true)
    try {
      replace(await http.post<Entry>(`${base}/${kind}/${item.id}/publication`, { revision: item.revision, active }))
      message.success(active ? '已发布' : '已下架')
    } catch { /* 请求错误由 API 客户端提示 */ }
    finally { setWorking(false) }
  }

  return <div>
    <Space wrap style={{ justifyContent: 'space-between', width: '100%', marginBottom: 16 }}>
      <div>
        <Typography.Text type="secondary">{plans ? '编辑并发布用户可以选用的训练计划。' : '搜索内置动作，维护显示资料或发布平台新增动作。'}</Typography.Text>
      </div>
      <Button type="primary" disabled={loading || loadError} onClick={() => open()}>新增{label}</Button>
    </Space>
    <Card>
      <Space wrap style={{ marginBottom: 16 }}>
        <Input.Search allowClear aria-label={`搜索${label}`} placeholder={plans ? '搜索计划名称' : '搜索名称、部位、器械或编号'} value={search}
          onChange={event => { setSearch(event.target.value); setPage(1) }} />
        <Select aria-label="筛选状态" value={status} style={{ minWidth: 115 }} onChange={value => { setStatus(value); setPage(1) }}
          options={[{ label: '全部状态', value: '' }, ...(plans ? [] : ['内置']), '草稿', '已发布', '已下架'].map(item =>
            typeof item === 'string' ? { label: item, value: item } : item)} />
        {loadError && <Button onClick={() => setReload(value => value + 1)}>重新加载</Button>}
      </Space>
      <Table<Entry> rowKey="id" dataSource={loading || loadError ? [] : filtered} loading={loading}
        locale={{ emptyText: loadError ? '加载失败，请重试。' : '未找到符合条件的内容。' }}
        pagination={{ current: page, pageSize: 20, showSizeChanger: false, onChange: setPage }}
        scroll={{ x: 640 }} columns={[
          { title: '名称', dataIndex: ['draft', 'name'], render: (_, item) => <Space orientation="vertical" size={0}>
            <strong>{item.draft.name}</strong>
            {!plans && <Typography.Text type="secondary">{originals.get(item.id)?.n || '平台动作'} · {item.id}</Typography.Text>}
          </Space> },
          { title: plans ? '训练模板' : '部位 / 器械', render: (_, item) => plans
            ? `${item.draft.blocks?.length || 0} 个`
            : `${part(item.draft.bodyPart)} / ${equipment(item.draft.equipment)}` },
          { title: '状态', render: (_, item) => <Tag color={item.active ? 'green' : undefined}>{statusOf(item)}</Tag> },
          { title: '操作', width: 218, render: (_, item) => <Space wrap>
            <Button type="link" size="small" disabled={working} onClick={() => open(item)}>编辑</Button>
            {item.revision > 0 && (!item.active || statusOf(item) !== '已发布') && <Popconfirm title={`发布此${label}？`}
              description="发布后用户可以在 Fitbest 中使用。" onConfirm={() => publish(item, true)}>
              <Button type="link" size="small" disabled={working}>发布</Button>
            </Popconfirm>}
            {item.active && <Popconfirm title={`下架此${label}？`}
              description={originals.has(item.id) ? '动作将恢复为内置资料。' : '已保存的用户训练仍可查看。'}
              onConfirm={() => publish(item, false)}>
              <Button type="link" size="small" danger disabled={working}>下架</Button>
            </Popconfirm>}
          </Space> },
        ]} />
    </Card>
    <Modal open={!!editor} title={`${editor?.revision || originals.has(editor?.id || '') ? '编辑' : '新增'}${label}`}
      width={plans ? 780 : 520} destroyOnHidden confirmLoading={working}
      okText="保存草稿" onOk={() => form.submit()} onCancel={() => { if (!working) setEditor(null) }}>
      {editor && <Form key={editor.id} form={form} layout="vertical" initialValues={editor.draft} preserve={false} onFinish={save}>
        <Form.Item name="name" label={`${label}名称`} rules={required}><Input maxLength={100} /></Form.Item>
        <Form.Item name="description" label={`${label}说明`}><Input.TextArea autoSize={{ minRows: 2, maxRows: 5 }} maxLength={2500} showCount /></Form.Item>
        {plans ? <PlanFields exerciseOptions={exerciseOptions} /> : <>
          <Form.Item name="bodyPart" label="训练部位" rules={required}><Select options={partOptions} disabled={originals.has(editor.id) || !!editor.published} /></Form.Item>
          <Form.Item name="equipment" label="训练器械" rules={required}><Select showSearch={{ optionFilterProp: 'label' }} options={equipmentOptions} disabled={originals.has(editor.id) || !!editor.published} /></Form.Item>
          {!originals.has(editor.id) && <Form.Item name="primaryMuscle" label="主要肌肉">
            <Select allowClear options={muscleOptions} disabled={!!editor.published} />
          </Form.Item>}
        </>}
      </Form>}
    </Modal>
  </div>
}
