import {localListPagination} from './listPagination';
import {useEffect,useMemo,useRef,useState} from 'react'
import {Alert,App,Button,Form,Input,InputNumber,Modal,Select,Space,Table,Upload} from 'antd'
import {at,bostonMarkers,heights,km,parseTrack,project,segments,type Profile,type Marker} from './mapProfile'
import {Pictures,MarkerPhoto,SceneText} from './MapPictures'


export const emptyProfile:Profile={points:[],segment_m:100,markers:[],source:'',smoothing:'标准'}
export function profileOf(p:any):Profile{
 return {points:p.points||[],source:p.source||'历史点位',segment_m:p.segment_m||100,smoothing:p.smoothing||'标准',
 markers:p.markers??(p.points??[]).filter((x:any)=>x.label).slice(0,200).map((x:any)=>({start:x.meters,end:x.meters,name:x.label,type:'地标',note:'',images:[]}))}
}
type Props={value:Profile;step:number;change?:(p:Profile)=>void;working?:(v:boolean)=>void}
const percent=(v:number)=>(v>0?'+':'')+v.toFixed(2)+'%'
// Douglas–Peucker on projected coordinates. Only the display polyline is reduced.
export function displayLine(points:number[][],scale:number){
 if(points.length<3)return points
 const keep=new Uint8Array(points.length)
 const stack=[0,points.length-1]
 keep[0]=keep[points.length-1]=1
 while(stack.length){
  const end=stack.pop()!,start=stack.pop()!
  const [x,y]=points[start],dx=points[end][0]-x,dy=points[end][1]-y
  const length=dx*dx+dy*dy
  let max=(0.75/scale)**2,split=-1
  for(let i=start+1;i<end;i++){
   const a=points[i][0]-x,b=points[i][1]-y
   const t=length?Math.max(0,Math.min(1,(a*dx+b*dy)/length)):0
   const dist=(a-dx*t)**2+(b-dy*t)**2
   if(dist>max){max=dist;split=i}
  }
  if(split>=0){keep[split]=1;stack.push(start,split,split,end)}
 }
 return points.filter((_,i)=>keep[i])
}
function SceneMap({value,pos,jump}:{value:Profile;pos:number;jump:(x:number)=>void}){
 const box=useRef<HTMLDivElement>(null),[w,width]=useState(640),[zoom,focus]=useState(false)
 useEffect(()=>{const r=new ResizeObserver(()=>width(Math.max(150,box.current?.clientWidth||640)));r.observe(box.current!);return()=>r.disconnect()},[])
 const a=value.points,h=300
 const base=useMemo(()=>{
  const xy=a.map(project),xs=xy.map(x=>x[0]),ys=xy.map(x=>x[1])
  const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys)
  return {xy,cx:(r+l)/2,cy:(t+b)/2,size:Math.min((w-56)/(r-l||1e-10),(h-62)/(b-t||1e-10))}
 },[a,w])
 const now=project(at(a,pos)),size=Math.min(2**25,Math.max(256,base.size*(zoom?5:1))),ox=(zoom?now[0]:base.cx)*size-w/2,oy=(zoom?now[1]:base.cy)*size-h/2
 const screen=([x,y]:number[])=>[x*size-ox,y*size-oy]
 const z=Math.min(17,Math.max(0,Math.round(Math.log2(size/256)))),u=size/2**z
 const tiles=[]
 for(let i=Math.floor(ox/u);i<=(ox+w)/u;i++)for(let j=Math.floor(oy/u);j<=(oy+h)/u;j++){
  const id=[z,j,i].join('/')
  tiles.push(<img key={id} alt="" referrerPolicy="no-referrer" style={{position:'absolute',left:i*u-ox,top:j*u-oy,width:u+.5,height:u+.5}} src={'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/'+id} onError={e=>e.currentTarget.hidden=true}/>)
 }
 const reduced=useMemo(()=>displayLine(base.xy,size),[base,size])
 const line=useMemo(()=>reduced.map(([x,y])=>[(x*size-ox).toFixed(1),(y*size-oy).toFixed(1)]).join(' '),[reduced,size,ox,oy])
 const [x,y]=screen(now)
 return <div className="scene-map" ref={box}>{tiles}
 <svg width="100%" height={h} style={{position:'relative'}} onClick={e=>{
 const rect=e.currentTarget.getBoundingClientRect();let nearest=Infinity,index=0
 base.xy.forEach((p,i)=>{const [x,y]=screen(p),dist=Math.hypot(e.clientX-rect.left-x,e.clientY-rect.top-y);if(dist<nearest){nearest=dist;index=i}})
 jump(a[index].meters)}}>
 <polyline points={line} stroke="white" strokeWidth={8} fill="none"/><polyline points={line} stroke="#bc4700" strokeWidth={4} fill="none"/>
 {value.markers.map((m,i)=>{const [x,y]=screen(project(at(a,m.start)));return <g key={i} transform={'translate('+x+','+y+')'} onClick={e=>{e.stopPropagation();jump(m.start)}}><title>{m.name}</title><circle r={12} fill="#213650" stroke="white" strokeWidth={2}/><text fill="white" textAnchor="middle" y={4} fontSize={12}>{i+1}</text></g>})}
 <circle cx={x} cy={y} r={8} fill="#e85d04" stroke="white" strokeWidth={3}/></svg>
 <Button style={{position:'absolute',top:8,left:8}} onClick={()=>focus(!zoom)}>{zoom?'查看全程':'聚焦当前位置'}</Button>
 <small>Esri · HERE · Garmin · USGS · © OpenStreetMap contributors</small></div>
}
function MarkForm({marker,limit,close,save}:{marker:Marker;limit:number;close:()=>void;save:(m:Marker)=>void}){
 const [form]=Form.useForm()
 return <Modal title="关键标注" open width={720} maskClosable={false} onCancel={close} onOk={()=>form.submit()} okText="保存标注">
 <Form form={form} layout="vertical" initialValues={marker} onFinish={v=>save({...marker,...v})}>
 <div className="scene-cols">
 <Form.Item label="标注名称" name="name" rules={[{required:true,whitespace:true}]}><Input maxLength={100}/></Form.Item>
 <Form.Item name="type" label="类型"><Select options={['起点','终点','地标','观赛点','爬坡段','下坡段','平缓段','补给点'].map(value=>({value}))}/></Form.Item>
 <Form.Item name="start" label="起始里程（米）" rules={[{required:true}]}><InputNumber min={0} max={limit} style={{width:'100%'}}/></Form.Item>
 <Form.Item name="end" label="结束里程（米，单点与起始相同）" dependencies={['start']} rules={[{required:true},{validator:(_,v)=>v>=form.getFieldValue('start')?Promise.resolve():Promise.reject(Error('结束不得早于起始'))}]}><InputNumber min={0} max={limit} style={{width:'100%'}}/></Form.Item></div>
 <Form.Item name="note" label="路段说明"><Input.TextArea rows={2} maxLength={600}/></Form.Item>
 <Form.Item name="images" label="标注图片"><Pictures/></Form.Item>
 </Form></Modal>
}
export default function MapStudio({value,step,change,working}:Props){
 const {modal,message}=App.useApp(),{points:a,markers,segment_m:interval}=value
 const [pos,setPos]=useState(0),[running,run]=useState(false),[busy,setBusy]=useState(false),[editing,edit]=useState<number>(),[filter,setFilter]=useState('')
 const controller=useRef<AbortController|undefined>(undefined)
 useEffect(()=>()=>controller.current?.abort(),[])
 const length=a[a.length-1]?.meters||0,s=Math.min(pos,length)
 const rows=useMemo(()=>segments(a,interval),[a,interval])
 const profile=useMemo(()=>{
  if(!rows.length)return ''
  const heights=a.map(p=>p.elevation!),lo=Math.min(...heights),span=Math.max(1,Math.max(...heights)-lo)
  return a.map(p=>[(p.meters/length*1000).toFixed(1),(104-98*(p.elevation!-lo)/span).toFixed(1)]).join(' ')
 },[rows])
 useEffect(()=>{if(!running)return;const t=setInterval(()=>setPos(p=>Math.min(length,p+length/600)),80);return()=>clearInterval(t)},[running,length])
 useEffect(()=>{if(pos>=length)run(false)},[pos,length])
 const jump=(n:number)=>{run(false);setPos(n)}
 async function work(task:(signal:AbortSignal)=>Promise<void>){
  if(busy)return
  const c=new AbortController();controller.current=c;working?.(true);setBusy(true)
  const timer=setTimeout(()=>c.abort(),90000)
  try{await task(c.signal)}catch(e){message.error(c.signal.aborted?'已取消或超时，请重试':(e as Error).message)}
  finally{clearTimeout(timer);setBusy(false);working?.(false)}
 }
 function load(file?:File){
  const apply=()=>work(async signal=>{
   if(file&&file.size>8388608)throw Error('文件须在 8 MB 内')
   const name=file?.name||'波士顿马拉松.csv'
   const points=parseTrack(name,file?await file.text():await (await fetch('/api/v1/map-scenes/boston.csv',{signal})).text())
   if(signal.aborted)return
   jump(0);change?.({...emptyProfile,source:name.slice(0,180),points,markers:file?[]:bostonMarkers})
  })
  if(a.length)modal.confirm({title:'替换当前路线？',content:'原有高程、标注和位置关联将被替换，素材库文件保留。',onOk:apply})
  else void apply()
 }
 const current=rows[Math.min(rows.length-1,Math.floor(s/interval))]
 function download(){
  const url=URL.createObjectURL(new Blob(['\ufeff起点m,终点m,起点海拔m,终点海拔m,坡度%\n'+rows.map(g=>[g.start,g.end,g.from.toFixed(2),g.to.toFixed(2),g.grade].join(',')).join('\n')],{type:'text/csv'}))
  const link=document.createElement('a');link.href=url;link.download='grades.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <>
 <div className="scene-layout"><section>
 {step===1&&<Space direction="vertical" style={{width:'100%'}} size={16}>
 <b>导入连续路线</b>
 <Upload.Dragger disabled={busy} accept=".gpx,.geojson,.json,.csv" showUploadList={false} beforeUpload={f=>{load(f);return false}}>
 <p>选择文件或拖放至此</p><small>GPX、GeoJSON、CSV · 最大 8 MB</small></Upload.Dragger>
 <a href="/api/v1/map-scenes/boston.csv" download>下载波士顿 CSV 示例</a>
 <Button disabled={busy} onClick={()=>load()}>导入波士顿路线与 8 处标注</Button>
 <Alert type="info" message="WGS84 经纬度，2 至 20000 点。预览时请求沿线地图瓦片。波士顿示例为公开路线等比换算，地标里程为估算值。"/>
 </Space>}
 {step===2&&<Space direction="vertical" size={16} style={{width:'100%'}}>
 <b>海拔与坡度</b>
 <label>分段长度（米） <Select disabled={busy} value={interval} options={[50,100,200,500].map(value=>({value}))} onChange={segment_m=>change?.({...value,segment_m})}/></label>
 <label>海拔平滑 <Select disabled={busy} value={value.smoothing} options={['标准','增强','保留原值'].map(value=>({value}))} onChange={smoothing=>change?.({...value,smoothing,points:a.map(p=>({...p,elevation:undefined}))})}/></label>
 <Alert type="info" message="优先使用文件海拔。缺失时向 AWS 请求沿线高程瓦片。标准采用 13/11 点移动平均，增强采用 21/15 点。请复核桥梁与隧道。"/>
 <Button type="primary" disabled={!length} loading={busy} onClick={()=>work(async signal=>{const points=await heights(a,value.smoothing,signal);if(!signal.aborted)change?.({...value,points})})}>获取海拔并计算坡度</Button>
 {busy&&<Button onClick={()=>controller.current?.abort()}>取消获取</Button>}
 {!!rows.length&&<span>共 {rows.length} 段 · 坡度按高差与里程差计算</span>}
 </Space>}
 {step>=3&&<>
 <Space wrap><b>关键标注 · {markers.length} 处</b>{step===3&&<Button type="primary" disabled={!length||markers.length>=200} onClick={()=>edit(-1)}>在当前位置标注</Button>}</Space>
 <div style={{maxHeight:430,overflow:'auto'}}>{markers.map((m,i)=><div className="scene-mark" key={i}>
 <Button type="link" onClick={()=>jump(m.start)}>{i+1}　{m.name}</Button>
 <div>{km(m.start)}{m.end>m.start?' – '+km(m.end):''} km · {m.type}</div>
 <SceneText text={m.note}/>{m.images.map(x=><MarkerPhoto key={x.media_url} src={x.media_url} alt={m.name}/>)}
 {step===3&&<Space><Button type="link" onClick={()=>edit(i)}>编辑</Button><Button type="link" onClick={()=>modal.confirm({title:'移除此标注？',onOk:()=>change?.({...value,markers:markers.filter((_,j)=>j!==i)})})}>移除</Button></Space>}</div>)}</div>
 </>}
 </section><section>
 {length>0?<><p>{value.source}　{a.length} 点 · {km(length)} km</p><SceneMap value={value} pos={s} jump={jump}/>
 <p><b>{km(s)} km</b>　{current&&<>海拔 {at(a,s).elevation.toFixed(2)} m　{current.type} {percent(current.grade)}</>}</p>
 <div>{markers.filter(m=>m.start<=s&&m.end>=s).map(m=><span key={m.name+'-'+m.start} style={{marginRight:8}}>{m.name}</span>)}</div>
 <input aria-label="当前位置"  style={{width:'100%',accentColor:'var(--kp-primary)'}} type="range" min={0} max={length} step="any" value={s} onChange={e=>jump(+e.target.value)}/>
 {profile&&<svg style={{width:'100%',height:116,cursor:'crosshair'}} viewBox="0 0 1000 108" preserveAspectRatio="none" onClick={e=>jump(e.nativeEvent.offsetX/e.currentTarget.clientWidth*length)}>
 <polygon points={'0,108 '+profile+' 1000,108'} fill="#fff1e8"/><polyline points={profile} fill="none" stroke="#bc4700" strokeWidth={2}/><path d={'M'+s/length*1000+' 0v108'} stroke="#1d2129" strokeWidth={3}/></svg>}
 {profile&&<div style={{display:'flex',justifyContent:'space-between',marginBottom:8}}><small>0 km</small><small>海拔变化 · 点击定位</small><small>{km(length)} km</small></div>}
 {step===4&&<Button onClick={()=>{if(s===length)setPos(0);run(!running)}}>{running?'暂停':'模拟行进'}</Button>}</>:<Alert message="请先导入路线"/>}
 </section></div>
 {editing!==undefined&&<MarkForm limit={length} marker={markers[editing]||{start:+s.toFixed(3),end:+s.toFixed(3),name:'',type:'地标',note:'',images:[]}} close={()=>edit(undefined)} save={m=>{
 const updated=markers.filter((_,i)=>i!==editing);updated.push(m);updated.sort((a,b)=>a.start-b.start);change?.({...value,markers:updated});jump(m.start);edit(undefined)
 }}/>}
 {(step===2||step===4)&&!!rows.length&&<>
 <Space style={{margin:'16px 0'}}><Select value={filter} options={['','上坡','平缓','下坡'].map(value=>({value,label:value||'全部地形'}))} onChange={setFilter}/><Button onClick={download}>导出全部坡度</Button></Space>
 <Table rowKey="start" scroll={{x:560}} pagination={{...localListPagination()}} dataSource={rows.filter(r=>!filter||r.type===filter)} columns={[
 {title:'里程 km',render:(_,r)=>km(r.start)+' – '+km(r.end)},{title:'海拔 m',render:(_,r)=>r.from.toFixed(2)+' → '+r.to.toFixed(2)},{title:'坡度',render:(_,r)=>percent(r.grade)},{title:'地形',dataIndex:'type'},{title:'操作',render:(_,r)=><Button type="link" onClick={()=>{jump(r.start);document.querySelector('.scene-map')?.scrollIntoView({block:'center'})}}>定位</Button>}]}/>
 </>}
 </>
}
