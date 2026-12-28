import {listPagination} from './listPagination';
import DictionaryField,{RouteTagChoice} from './DictionaryField';
import MapStudio,{emptyProfile,profileOf} from './MapStudio';
import {Pictures,SceneText} from './MapPictures';
import type {Pic} from './mapProfile';
import {useEffect,useRef,useState} from 'react';
import {Alert,App,Button,Card,Drawer,Form,Input,Select,Space,Table,Tag,Steps,Image} from 'antd';
import {SceneImage,request,type ContentItem} from './api';
import './mapScenesBplus.css';
type Option={id:string;kind:string;revision:number;name:string};
const states:Record<string,string>={DRAFT:'草稿',PUBLISHED:'发布',OFFLINE:'下线'};
export default function MapScenes(){return <App><SceneManager/></App>}
function SceneManager(){
 const {message,modal}=App.useApp();
 const [step,setStep]=useState(0),[profile,setProfile]=useState(emptyProfile),[cover,setCover]=useState<Pic[]>([]),[working,setWorking]=useState(false);
 const [items,setItems]=useState<ContentItem[]>([]),[refs,setRefs]=useState<Option[]>([]),[editing,setEditing]=useState<ContentItem|null>(null),[preview,setPreview]=useState<ContentItem|null>(null);
 const [busy,setBusy]=useState(false),[optionLoading,setOptionLoading]=useState(false),[optionLimited,setOptionLimited]=useState(false),[error,setError]=useState(''),[optionError,setOptionError]=useState(''),[dirty,setDirty]=useState(false);
 const [input,setInput]=useState(''),[query,setQuery]=useState(''),[status,setStatus]=useState<string>(),[page,setPage]=useState(1);
 const listSeq=useRef(0),optionSeq=useRef(0),writeLock=useRef(false),initialForm=useRef('');const [form]=Form.useForm();
 const [total,setTotal]=useState(0),[size,setSize]=useState(20)
 const detailSeq=useRef(0)
 async function load(){
  const seq=++listSeq.current
  detailSeq.current++
  setBusy(true);setError('');setItems([])
  try{
   const params=new URLSearchParams({page:String(page),size:String(size),q:query,status:status||''})
   const result=await request<{items:ContentItem[];total:number}>('content/maps?'+params)
   if(seq!==listSeq.current)return
   setTotal(result.total)
   const last=Math.max(1,Math.ceil(result.total/size))
   if(page>last)setPage(last)
   else setItems(result.items)
  }catch(e){if(seq===listSeq.current){setTotal(0);setError((e as Error).message)}}
  finally{if(seq===listSeq.current)setBusy(false)}
 }
 async function openScene(item:ContentItem,editing:boolean){
  const seq=++detailSeq.current
  setBusy(true)
  try{
   const detail=await request<ContentItem>('content/maps/'+item.id)
   if(seq!==detailSeq.current)return
   if(editing)edit(detail)
   else setPreview(detail)
  }catch(e){if(seq===detailSeq.current)message.error((e as Error).message)}
  finally{if(seq===detailSeq.current)setBusy(false)}
 }
 const [optionSearch,setOptionSearch]=useState('');
 useEffect(()=>{
  if(!editing)return;
  const timer=window.setTimeout(()=>void loadOptions(),250);
  return ()=>{window.clearTimeout(timer);optionSeq.current++};
 },[optionSearch,editing]);
 async function loadOptions(){
  const selected=(form.getFieldValue('selected_refs')||[]).join(',');const seq=++optionSeq.current;setOptionLoading(true);setOptionError('');setOptionLimited(false);setRefs([]);try{const r=await request<{items:Option[];limited:boolean}>('content/maps/options?'+new URLSearchParams({page_size:'20',keyword:optionSearch,selected}));if(seq===optionSeq.current){setRefs(r.items);setOptionLimited(r.limited);}}catch(e){if(seq===optionSeq.current)setOptionError((e as Error).message);}finally{if(seq===optionSeq.current)setOptionLoading(false);}}
 useEffect(()=>{void load();return()=>{listSeq.current++;optionSeq.current++;detailSeq.current++;}},[page,size,query,status]);
 function edit(item?:ContentItem){
 setStep(0);setProfile(item?profileOf(item.payload):emptyProfile)
 const p=item?.payload
 setCover(p?.media_url?[{media_url:p.media_url,media_asset_id:p.media_asset_id,media_asset_revision:p.media_asset_revision}]:[])
 setEditing(item||{id:crypto.randomUUID(),kind:'MAP_SCENE',revision:0,status:'DRAFT',published_revision:null,payload:{}});form.resetFields();form.setFieldsValue(item?{...item.payload,selected_refs:(item.payload.associations??[]).map((r:any)=>r.id)}:{sport:'running',points:[],selected_refs:[]});initialForm.current=JSON.stringify(form.getFieldsValue(true));setDirty(false);setOptionSearch("");}
 function close(){if(working||writeLock.current)return;if(!dirty&&initialForm.current===JSON.stringify(form.getFieldsValue(true))){optionSeq.current++;setEditing(null);return;}modal.confirm({title:'放弃未保存的修改？',content:'当前场景尚未保存。',okText:'放弃修改',cancelText:'继续编辑',onOk:()=>{optionSeq.current++;setDirty(false);setEditing(null);}});}
 async function save(){if(!editing||writeLock.current||optionLoading||optionError)return;if(!profile.points.length){message.warning('请先导入路线');setStep(1);return}
 const value=await form.validateFields().catch(()=>{setStep(0);return undefined});if(!value||writeLock.current)return;const selected=(value.selected_refs||[]).map((id:string)=>refs.find(r=>r.id===id));if(selected.some((r:Option|undefined)=>!r)){message.error('关联内容已下架，请重新选择');return;}const {selected_refs:_,...payload}=value;writeLock.current=true;setBusy(true);try{await request('content',{id:editing.id,kind:'MAP_SCENE',expected_revision:editing.revision,payload:{...payload,content_classification_enforced:true,...profile,scene_version:2,...cover[0],associations:selected.map((r:Option)=>({id:r.id,kind:r.kind,revision:r.revision}))}});setEditing(null);setDirty(false);message.success('地图场景已保存');await load();}catch(e){message.error((e as Error).message);}finally{writeLock.current=false;setBusy(false);}}
 function change(item:ContentItem,action:string){modal.confirm({title:action==='PUBLISH'?'发布场景？':'下线当前发布版本？',content:item.payload.name,okText:'确认',cancelText:'取消',onOk:async()=>{if(writeLock.current)return;writeLock.current=true;setBusy(true);try{await request(`content/${item.id}/state`,{revision:item.revision,action,reason:''});await load();}catch(e){message.error((e as Error).message);throw e;}finally{writeLock.current=false;setBusy(false);}}});}
 function navigate(index:number){
 if(index>1&&!profile.points.length){message.warning('请先导入路线');setStep(1);return}
 if(index>2&&profile.points.some(p=>p.elevation==null)){message.warning('请先完成海拔计算');setStep(2);return}
 setStep(index)
 }
 return <Card className="bplus-map-scenes" title="场景列表" extra={<Space wrap><Button disabled={busy} onClick={()=>void load()}>刷新</Button>{<Button type="primary" disabled={busy||!!error} onClick={()=>edit()}>新增场景</Button>}</Space>}>
  <Alert showIcon type="info" message="保存为新草稿不影响当前发布版本。发布前请复核高程、图片授权和关联内容。" style={{marginBottom:16}}/>
  <Space wrap style={{marginBottom:16}}><Input maxLength={120} aria-label="场景名称" placeholder="场景名称" value={input} onChange={e=>setInput(e.target.value)} onPressEnter={()=>{setQuery(input.trim());setPage(1)}}/><Select aria-label="场景状态" placeholder="全部状态" allowClear style={{width:140}} value={status} options={Object.entries(states).map(([value,label])=>({value,label}))} onChange={v=>{setStatus(v);setPage(1)}}/><Button type="primary" onClick={()=>{setQuery(input.trim());setPage(1)}}>查询</Button><Button onClick={()=>{setInput('');setQuery('');setStatus(undefined);setPage(1)}}>重置</Button></Space>
  {error&&<Alert showIcon type="error" message={error} action={<Button onClick={()=>void load()}>重试</Button>} style={{marginBottom:16}}/>}  <Table<ContentItem> rowKey="id" loading={busy} dataSource={items} scroll={{x:800}} pagination={{current:page,total,pageSize:size,...listPagination,showTotal:n=>error?'—':`共 ${n} 条`,onChange:(n,s)=>{setPage(size===s?n:1);setSize(s)}}} columns={[
   {title:'名称',ellipsis:true,render:(_,i)=><Button type="link" onClick={()=>void openScene(i,false)}>{i.payload.name}</Button>},
   {title:'距离',render:(_,i)=>i.payload.distance_meters==null?'—':`${i.payload.distance_meters} 米`},{title:'点位数',render:(_,i)=>i.payload.point_count??'—'},
   {title:'状态',render:(_,i)=><Tag>v{i.revision} · {states[i.status]??i.status}{i.published_revision&&i.published_revision!==i.revision?" · 在用 v"+i.published_revision:""}</Tag>},
   {title:'操作',width:280,render:(_,i)=><Space wrap>{<Button type="link" onClick={()=>void openScene(i,true)}>编辑</Button>}{i.revision!==i.published_revision&&<Button type="link" onClick={()=>change(i,'PUBLISH')}>发布</Button>}{!!i.published_revision&&<Button type="link" onClick={()=>change(i,'OFFLINE')}>下线</Button>}</Space>}]} />
  <Drawer className="bplus-map-drawer" title={editing?.revision?'编辑地图场景':'新增地图场景'} width="min(1120px, calc(100vw - 24px))" destroyOnHidden open={!!editing} onClose={close} maskClosable={false} keyboard={!busy} closable={!busy&&{'aria-label':'关闭场景编辑'}} footer={<Space><Button disabled={busy||working} onClick={close}>取消</Button><Button type="primary" loading={busy} disabled={working||optionLoading||!!optionError} onClick={()=>void save()}>保存草稿</Button>
   {step>0&&<Button disabled={working||busy} onClick={()=>setStep(step-1)}>上一步</Button>}
   {step<4&&<Button type="primary" disabled={working||busy} onClick={()=>navigate(step+1)}>下一步</Button>}</Space>}>
   {optionLoading&&<Alert showIcon type="info" message="正在加载已发布课程和计划" style={{marginBottom:16}}/>}{optionError&&<Alert showIcon type="error" message={optionError} action={<Button onClick={()=>void loadOptions()}>重试</Button>} style={{marginBottom:16}}/>}{optionLimited&&<Alert showIcon type="warning" message="课程和计划各最多提供最近 500 条已发布选项。" style={{marginBottom:16}}/>}
   <Select className="scene-step-select" aria-label="跳转步骤" value={step} disabled={working||busy} onChange={navigate} options={['基本信息','导入路线','海拔与坡度','关键标注','预览'].map((name,i)=>({value:i,label:(i+1)+' / 5　'+name}))}/>
   <Steps className="scene-steps" responsive={false} size="small" style={{marginBottom:20,overflowX:'auto'}} current={step} onChange={working||busy?undefined:navigate} items={['基本信息','导入路线','海拔与坡度','关键标注','预览'].map(title=>({title}))}/>
   <Form style={{display:step?'none':'block'}} form={form} layout="vertical" disabled={busy||optionLoading||!!optionError} onValuesChange={()=>setDirty(true)}><DictionaryField kind="training_goal" field="goal" label="适用目标" current={editing?.revision?editing.payload:undefined} open={!!editing}/>
    <Form.Item name="name" label="场景名称" rules={[{required:true,whitespace:true,max:120,message:'请填写不超过 120 字的名称'}]}><Input maxLength={120}/></Form.Item><Form.Item label="封面图片"><Pictures single value={cover} onChange={pics=>{setCover(pics);setDirty(true)}}/></Form.Item>
    <Form.Item name="city" label="地区"><Input maxLength={180}/></Form.Item>
    <Form.Item name="description" label="场景介绍"><Input.TextArea maxLength={600}/></Form.Item>
    <DictionaryField kind="training_difficulty" field="difficulty" current={editing?.revision?editing.payload:undefined} open={!!editing}/><Form.Item name="sport" label="运动类型" rules={[{required:true,message:'请选择运动类型'}]}><Select options={[{value:'running',label:'跑步'},{value:'cycling',label:'骑行'}]}/></Form.Item><RouteTagChoice form={form} open={!!editing} current={editing?.revision?editing.payload:undefined}/>
    <Form.Item name="selected_refs" label="关联已发布课程 / 计划"><Select mode="multiple" showSearch filterOption={false} onSearch={setOptionSearch} options={refs.map(r=>({value:r.id,label:`${r.name} · v${r.revision}`}))}/></Form.Item>
   </Form>
   {step===4&&<Space><b>{form.getFieldValue('name')}</b>{cover[0]&&<SceneImage loading="lazy" width={108} src={cover[0].media_url}/>}</Space>}
   {step>0&&<MapStudio key={step} step={step} value={profile} working={setWorking} change={v=>{setProfile(v);setDirty(true)}}/>}
  </Drawer>
  <Drawer width="min(1120px, calc(100vw - 24px))" title={preview?.payload.name||'地图场景详情'} open={!!preview} onClose={()=>setPreview(null)} destroyOnHidden>
   {preview&&<><Space wrap>{preview.payload.media_url&&<SceneImage loading="lazy" width={156} src={preview.payload.media_url}/>}<div>{preview.payload.city} · {preview.payload.goal} · {preview.payload.difficulty}<SceneText text={preview.payload.description}/></div></Space>
   <MapStudio step={4} value={profileOf(preview.payload)}/>
   <p>关联内容：{(preview.payload.associations??[]).map((r:any)=>r.snapshot?.name??'—').join('、')||'无'}</p></>}
  </Drawer>
 </Card>;
}
