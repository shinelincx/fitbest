import {useEffect,useRef,useState} from 'react'
import {App,Button,Image,Input,Modal,Space,Upload} from 'antd'
import {SceneImage,request} from './api'
import type {Pic} from './mapProfile'

type Asset={name:string;id:string;revision:number;archived:boolean;expired:boolean;media_type:string}
const pic=(x:Pick<Asset,'id'|'revision'>):Pic=>({media_asset_id:x.id,media_asset_revision:x.revision,media_url:'/api/v1/map-scenes/assets/'+x.id+'/versions/'+x.revision+'/file'})
export function Pictures({value=[],onChange,single=false}:{value?:Pic[];onChange?:(v:Pic[])=>void;single?:boolean}){
 const {message}=App.useApp()
 const [lib,setLib]=useState<Asset[]>(),[file,setFile]=useState<File>(),[date,setDate]=useState(''),[q,setQ]=useState(''),[loading,setLoading]=useState(false)
 function add(p:Pic){onChange?.(single?[p]:[...value.filter(x=>x.media_url!==p.media_url),p]);setLib(undefined)}
 async function library(){
  setLoading(true);setQ('')
  try{const {items}=await request<{items:Asset[]}>('content/assets');setLib(items.filter(a=>!a.archived&&!a.expired&&a.media_type.startsWith('image/')))}
  catch(e){message.error((e as Error).message)}finally{setLoading(false)}
 }
 async function upload(){
  if(!file||!date||loading)return
  setLoading(true)
  try{
   const body=new FormData()
   body.append('metadata',new Blob([JSON.stringify({id:crypto.randomUUID(),expected_revision:0,name:file.name.slice(0,120),category:single?'cover':'map',expires_on:date})],{type:'application/json'}))
   body.append('file',file)
   add(pic(await request<{id:string;revision:number}>('content/assets',body)))
   setFile(undefined);message.success('图片已存入素材库')
  }catch(e){message.error((e as Error).message)}finally{setLoading(false)}
 }
 return <Space wrap>
 {value.map((p,i)=><Space key={p.media_url}><SceneImage loading="lazy" width={96} height={60} style={{objectFit:'cover'}} src={p.media_url}/><Button type="link" onClick={()=>onChange?.(value.filter((_,j)=>j!==i))}>移除</Button></Space>)}
 {<Upload accept="image/jpeg,image/png,image/webp" showUploadList={false} beforeUpload={async f=>{
  if(f.size>5242880||!['image/png','image/jpeg','image/webp'].includes(f.type)){message.error('请选择 5 MB 内的 JPG、PNG 或 WebP 图片');return false}
  try{
   if(f.type==='image/webp'){
    const bmp=await createImageBitmap(f),c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;c.getContext('2d')!.drawImage(bmp,0,0);bmp.close()
    const blob=await new Promise<Blob|null>(resolve=>c.toBlob(resolve));if(!blob||blob.size>5242880)throw Error()
    setFile(new File([blob],f.name.replace(/\.webp$/i,'.png'),{type:'image/png'}))
   }else setFile(f)
   setDate('')
  }catch{message.error('图片转换失败或转换后超过 5 MB')}
  return false
 }}><Button disabled={loading}>上传图片</Button></Upload>}
 <Button loading={loading} onClick={library}>从素材库选择</Button>
 <Modal title="上传到素材库" open={!!file} confirmLoading={loading} onCancel={()=>!loading&&setFile(undefined)} onOk={upload} okButtonProps={{disabled:!date}} width={520}>
 <p>{file?.name} · 请确认图片已获授权。取消场景编辑不会删除已上传素材。</p>
 <label>版权有效至<Input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label></Modal>
 <Modal title="从素材库选择" width={720} open={!!lib} onCancel={()=>setLib(undefined)} footer={null}>
 <Input placeholder="搜索图片名称" value={q} onChange={e=>setQ(e.target.value)}/>
 <div className="scene-gallery">{lib?.filter(x=>x.name.includes(q)).map(a=><button type="button" key={a.id} onClick={()=>add(pic(a))}><SceneImage preview={false} width={120} loading="lazy" src={pic(a).media_url} alt=""/>{a.name}</button>)}</div>
 {!lib?.some(x=>x.name.includes(q))&&'暂无可选图片'}</Modal>
 </Space>
}

export function SceneText({text=''}:{text?:string}){
 const [body,credit]=text.split('\n📷 ')
 return <div style={{overflowWrap:'anywhere'}}>{body}{credit&&<details>
  <summary style={{cursor:'pointer'}}>实景图片来源</summary>
  {credit.split(/(https:\/\/[^\s]+)/).map((v,i)=>/^https:\/\/(commons.wikimedia.org|creativecommons.org)\//.test(v)
   ?<a key={i} href={v} target="_blank" rel="noreferrer">{v.includes('commons.')?'原图':'许可'}</a>:v)}
 </details>}</div>
}

export function MarkerPhoto({src,alt}:{src:string;alt:string}){
 const ref=useRef<HTMLDivElement>(null)
 const [visible,show]=useState(false)
 useEffect(()=>{
  const node=ref.current
  if(!node||!window.IntersectionObserver){show(true);return}
  const observer=new IntersectionObserver(entries=>{
   if(entries.some(entry=>entry.isIntersecting)){show(true);observer.disconnect()}
  })
  observer.observe(node)
  return ()=>observer.disconnect()
 },[])
 return <div ref={ref} style={{width:68,height:44,display:'inline-block'}}>
  {visible&&<SceneImage loading="lazy" width={68} height={44} style={{objectFit:'cover'}} src={src} alt={alt}/>}
 </div>
}
