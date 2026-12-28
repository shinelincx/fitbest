import {useState,useEffect} from 'react'
import {Alert,App,Button,Card,Drawer,Empty,Pagination,Select,Space,Spin} from 'antd'
import {PublicMap,type ContentItem} from './api'
import MapStudio,{profileOf} from './MapStudio'
import {SceneText} from './MapPictures'
import './mapScenesBplus.css'

export default function MapCatalog(){
  const [sport,setSport]=useState('')
  const [difficulty,setDifficulty]=useState('')
  const [page,setPage]=useState(1)
  const [id,select]=useState('')
  const [retry,reload]=useState(0)
  const [busy,setBusy]=useState(true)
  const [error,setError]=useState(false)
  const [scene,setScene]=useState<ContentItem>()
  const [result,setResult]=useState<{items:ContentItem[],total:number}>({items:[],total:0})
  useEffect(()=>{
    const c=new AbortController()
    setBusy(true);setError(false);setScene(undefined)
    const query=new URLSearchParams({sport,difficulty,page:String(page),size:'20'})
    fetch('/api/v1/map-scenes'+(id?'/'+id:'?'+query),{signal:c.signal,cache:'no-store'})
      .then(r=>{if(!r.ok)throw Error();return r.json()})
      .then(data=>{if(!c.signal.aborted){if(id)setScene(data);else setResult(data)}})
      .catch(()=>{if(!c.signal.aborted)setError(true)})
      .finally(()=>{if(!c.signal.aborted)setBusy(false)})
    return ()=>c.abort()
  },[id,page,sport,difficulty,retry])
  const failure=<Alert type="warning" title="场景暂不可用" action={<Button onClick={()=>reload(retry+1)}>重试</Button>}/>
  return <App><PublicMap.Provider value={true}><main style={{padding:20,maxWidth:1200,margin:'0 auto'}}>
    <Space wrap style={{marginBottom:18}}>
      <h2 style={{margin:0,marginRight:14}}>地图场景</h2>
      <Select aria-label="运动类型" value={sport} onChange={v=>{setPage(1);setSport(v)}} options={[
        {value:'',label:'全部运动'},{value:'running',label:'跑步'},{value:'cycling',label:'骑行'}]}/>
      <Select aria-label="难度" value={difficulty} onChange={v=>{setPage(1);setDifficulty(v)}}
        options={['','入门','进阶','高手'].map(v=>({value:v,label:v||'全部难度'}))}/>
    </Space>
    {error&&!id?failure:busy&&!id?<Spin/>:result.total===0?<Empty description="暂无已发布场景"/>:
      <section style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(260px,100%),1fr))',gap:16}}>
        {result.items.map(({id,payload:p})=><Card key={id} hoverable size="small"
          onClick={()=>select(id)} cover={p.media_url?<img loading="lazy" alt="" src={p.media_url} style={{aspectRatio:'16 / 9',objectFit:'cover'}}/>:undefined}>
          <Button type="link" style={{padding:0,fontWeight:600}}>{p.name}</Button>
          <div>{p.sport==='running'?'跑步':'骑行'} · {(p.distance_meters/1000).toFixed(2)} km · {p.difficulty}</div>
        </Card>)}
      </section>}
    <Pagination hideOnSinglePage pageSize={20} current={page} total={result.total} showSizeChanger={false} onChange={setPage}/>
    <Drawer title={scene?.payload.name??'路线详情'} open={!!id} onClose={()=>select('')} width="min(1120px,100vw)" destroyOnHidden>
      {error?failure:busy||!scene?<Spin/>:<>
        <p>{scene.payload.city} · {scene.payload.goal} · {scene.payload.difficulty}</p>
        <SceneText text={scene.payload.description}/>
        <MapStudio step={4} value={profileOf(scene.payload)}/>
      </>}
    </Drawer>
  </main></PublicMap.Provider></App>
}
