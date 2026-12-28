import { useEffect, useState } from 'react'
import { Alert, App, Button, Drawer, Form, Input, InputNumber, Popconfirm, Select, Space, Table, Tag, Checkbox } from 'antd'
import http from '@/api/http'
import StructuredModeFields, { structuredPreview, structuredValues } from './StructuredModeFields'

const endpoint = '/admin/system/equipment-content/modes'
const states: Record<string,string> = { DRAFT:'草稿', REVIEWING:'待审核', PUBLISHED:'已发布', OFFLINE:'已下线' }
type Payload = Record<string, any>
type Entry = { id:string; revision:number; published_revision?:number; status:string; payload:Payload }
const required = [{ required:true, message:'请填写此项' }]

export default function ModeTemplates() {
  return <App><Manager /></App>
}

function Manager() {
  const { modal, message } = App.useApp()
  const [rows,setRows] = useState<Entry[]>([])
  const [failed,setFailed] = useState(false)
  const [busy,setBusy] = useState(false)
  const [detail,setDetail] = useState<Entry>()
  const [edit,setEdit] = useState<Entry>()
  const [filters,setFilters] = useState<Payload>({})
  const [form] = Form.useForm()
  const catalog = Form.useWatch('catalog_id',form)
  const models = new Map(rows.map(r=>[r.payload.catalog_id,r.payload]))
  const model = models.get(catalog)
  const options = (key:string) => Array.from(new Map(rows.map(({payload:p})=>[p[key],{
    value:p[key], label:key==='catalog_id'?p.catalog_code+' · '+p.catalog_name:p[key],
  }])).values())
  async function load() {
    setBusy(true)
    try { setRows(await http.get<Entry[]>(endpoint)); setFailed(false) }
    catch { setFailed(true) }
    finally { setBusy(false) }
  }
  useEffect(()=>{ void load() },[])
  function open(row?:Entry) {
    const p = row?.payload
    setDetail(undefined)
    setEdit(row ?? {id:crypto.randomUUID(),revision:0,status:'DRAFT',payload:{}})
    form.resetFields()
    form.setFieldsValue(p ? {...structuredClone(p),public_visible:p.public_visible??false,
      exercise:p.exercise_id && p.exercise_id+'/'+p.exercise_revision} : { public_visible:false })
  }
  function close() {
    if (!form.isFieldsTouched()) setEdit(undefined)
    else modal.confirm({title:'放弃尚未保存的修改？',onOk:()=>setEdit(undefined)})
  }
  async function change(row:Entry, action:string, payload?:Payload) {
    setBusy(true)
    try {
      await http.put(endpoint+'/'+row.id,{action,revision:row.revision,payload})
      setEdit(undefined)
      message.success(action==='save'?'草稿已保存':action==='publish'?'已发布':'已下线')
      await load()
    } catch { setBusy(false) }
  }
  function save(values:Payload) {
    if (!edit || !model) return
    const p:Payload = model.sport ? structuredValues(values,form) : {...values,mode_type:'interval',
      stages:values.stages.map((s:Payload)=>({seconds:s.seconds,meters:0,targets:{}}))}
    delete p.exercise
    if (model.sport==='strength') {
      delete p.stages
      delete p.repeats
      delete p.mode_type
    } else delete p.sets
    for (const key of ['catalog_code','catalog_name','training_category','sport','exercise_id','exercise_name','exercise_revision']) {
      p[key]=model[key]
    }
    for (const key of ['goal','difficulty']) p[key+'_code']=rows.find(r=>r.payload[key]===p[key])?.payload[key+'_code']
    p.difficulty_label=p.difficulty
    p.media_url=edit.payload.media_url??''
    void change(edit,'save',p)
  }
  const visible=rows.filter(({payload:p,status})=>Object.entries(filters).every(([key,value])=>
    !value || (key==='status'?status===value:key==='name'?p.name.includes(value):p[key]===value)))
  const preview=detail?.payload
  return <>
    <h2>模式模板</h2>
    {failed && <Alert type="error" title="模板加载失败" action={<Button onClick={load}>重试</Button>}/>}
    <Space wrap style={{marginBottom:16}}>
      <Input.Search allowClear placeholder="搜索模板名称" onChange={e=>setFilters({...filters,name:e.target.value})}/>
      {Object.entries({catalog_id:'基础型号',difficulty:'难度',goal:'训练目标',status:'状态'}).map(([key,label])=>
        <Select key={key} allowClear placeholder={label} style={{width:key==='catalog_id'?230:140}}
          options={key==='status'?Object.entries(states).map(([value,label])=>({value,label})):options(key)}
          onChange={v=>setFilters({...filters,[key]:v})}/>)}
      <Button type="primary" disabled={busy||!rows.length} onClick={()=>open()}>新增模式模板</Button>
    </Space>
    <Table<Entry> rowKey="id" loading={busy} dataSource={visible} scroll={{x:960}} pagination={{pageSize:20,showSizeChanger:false,showTotal:n=>'共 '+n+' 条'}}
      columns={[
        {title:'名称',render:(_,r)=><Button type="link" onClick={()=>setDetail(r)}>{r.payload.name}</Button>},
        {title:'基础型号',render:(_,r)=>r.payload.catalog_code+' · '+r.payload.catalog_name},
        {title:'类型',render:(_,r)=>r.payload.sets?'力量':'有氧'},
        {title:'难度',dataIndex:['payload','difficulty']},{title:'目标',dataIndex:['payload','goal']},
        {title:'版本与状态',render:(_,r)=><><Tag color={r.status==='PUBLISHED'?'green':'default'}>v{r.revision} {states[r.status]}</Tag>
          {r.published_revision && r.status!=='PUBLISHED' && '线上 v'+r.published_revision}</>},
        {title:'操作',render:(_,r)=><Space><Button size="small" onClick={()=>open(r)}>编辑</Button>
          {r.status!=='PUBLISHED' && <Popconfirm title="将当前版本发布到器械目录？" onConfirm={()=>change(r,'publish')}><Button size="small">发布</Button></Popconfirm>}
          {r.published_revision && <Popconfirm title="下线当前发布版本？" onConfirm={()=>change(r,'offline')}><Button size="small" danger>下线</Button></Popconfirm>}
        </Space>},
      ]}/>
    <Drawer title={preview?.name} open={!!detail} onClose={()=>setDetail(undefined)} extra={<Button onClick={()=>open(detail)}>编辑</Button>}>
      {preview && <><p>{preview.catalog_code} · {preview.goal} · {preview.difficulty}</p>
        {preview.sport?structuredPreview(preview):<ol>{preview.stages.map((v:Payload,i:number)=><li key={i}>{v.seconds} 秒</li>)}</ol>}</>}
    </Drawer>
    <Drawer forceRender title={edit?.revision?'编辑模式模板':'新增模式模板'} open={!!edit} onClose={close}
      size="large" extra={<Button loading={busy} type="primary" onClick={()=>form.submit()}>保存草稿</Button>}>
      <Form layout="vertical" form={form} onFinish={save}>
        <Form.Item name="name" label="模板名称" rules={required}><Input maxLength={120}/></Form.Item>
        <Form.Item name="catalog_id" label="基础型号" rules={required}><Select disabled={!!edit?.revision} options={options('catalog_id')}
          onChange={id=>{
            const m=models.get(id)!
            form.setFieldsValue({training_category:m.training_category,sport:m.sport,exercise:m.exercise_id && m.exercise_id+'/'+m.exercise_revision,
              stages:[],sets:[],mode_type:m.sport?'continuous':'interval',repeats:1})
          }}/></Form.Item>
        <Space>
          <Form.Item name="difficulty" label="难度" rules={required}><Select style={{width:130}} options={options('difficulty')}/></Form.Item>
          <Form.Item name="goal" label="训练目标" rules={required}><Select style={{width:150}} options={options('goal')}/></Form.Item>
        </Space>
        <Form.Item hidden name="training_category"><Input/></Form.Item>
        {model && (model.sport?<StructuredModeFields exercises={model.exercise_id?[{id:model.exercise_id,published_revision:model.exercise_revision,payload:{name:model.exercise_name}}]:[]}/>:
          <><Form.Item name="public_visible" valuePropName="checked"><Checkbox>在公开器械目录展示</Checkbox></Form.Item>
          <Form.List name="stages">{(fields,{add,remove})=><>
            {fields.map(({key,name})=><Space key={key}><Form.Item name={[name,'seconds']} label={'阶段 '+(name+1)+'（秒）'} rules={required}>
              <InputNumber min={1} max={86400} precision={0}/></Form.Item><Button onClick={()=>remove(name)}>删除</Button></Space>)}
            <Button onClick={()=>add({seconds:60})}>添加定时阶段（至少两段）</Button></>}</Form.List></>)}
      </Form>
    </Drawer>
  </>
}
