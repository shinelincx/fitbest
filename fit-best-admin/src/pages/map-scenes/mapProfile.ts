export type Point={longitude:number;latitude:number;meters:number;label:string;raw_elevation?:number;elevation?:number}
export type Pic={media_asset_id?:string;media_asset_revision?:number;media_url:string}
export type Marker={name:string;start:number;end:number;type:string;note:string;images:Pic[]}
export type Profile={points:Point[];markers:Marker[];source:string;segment_m:number;smoothing:string}
export const km=(s:number)=>(s/1000).toFixed(3)
const round=(x:number)=>+x.toFixed(7)
const valid=(x:unknown)=>x!=null&&String(x).trim()!==''&&Number.isFinite(Number(x))
export function parseTrack(name:string,text:string):Point[]{
 let rows:any[][]=[],measured=false
 if(/\.gpx$/i.test(name)){
  const doc=new DOMParser().parseFromString(text,'application/xml')
  if(doc.querySelector('parsererror')||doc.querySelectorAll('trkseg,rte').length>1)throw Error('请导入一条连续的 GPX 路线')
  rows=Array.from(doc.querySelectorAll('trkpt,rtept'),p=>[p.getAttribute('lon'),p.getAttribute('lat'),p.querySelector('ele')?.textContent,undefined,p.querySelector('name')?.textContent])
 }else if(/\.csv$/i.test(name)){
  const [head,...lines]=text.trim().split(/\r?\n/),h=head.toLowerCase().split(',').map(x=>x.trim())
  const columns=[/^(经度|lon|lng|longitude)$/, /^(纬度|lat|latitude)$/, /^(地形高程m|海拔|ele|elevation|altitude)$/, /^(比赛米数|累计米数|meters)$/, /^(名称|label)$/].map(r=>h.findIndex(k=>r.test(k)))
  measured=columns[3]>=0
  rows=lines.map(line=>{const a=line.split(',');return columns.map(i=>a[i])})
 }else{
  const data=JSON.parse(text),geo=data.features?.[0]?.geometry??data.geometry??data
  if(data.features?.length>1||geo.type!=='LineString')throw Error('请选择单条 GeoJSON LineString')
  rows=geo.coordinates.map(([x,y,z]:number[])=>[x,y,z])
 }
 if(rows.length<2||rows.length>20000)throw Error('支持 2 至 20000 个点')
 const points:Point[]=[]
 rows.forEach(([x,y,z,m,label],i)=>{
  if(!valid(x)||!valid(y)||Math.abs(x)>180||Math.abs(y)>85)throw Error('坐标无效，点位 '+(i+1))
  const last=points[i-1]
  const meters=measured?+m:i?round(last.meters+Math.hypot((x-last.longitude)*111320*Math.cos(y*Math.PI/180),(y-last.latitude)*111132)):0
  if((measured&&!valid(m))||meters>1e6||(i?meters<=last.meters:meters!==0))throw Error('首点里程应为 0，后续严格递增且不超过 1000 km。异常点 '+(i+1))
  if(valid(z)&&(+z< -500||+z>9000))throw Error('高程异常，点位 '+(i+1))
  points.push({longitude:round(+x),latitude:round(+y),meters,label:(label||'').slice(0,100),raw_elevation:valid(z)?+z:undefined})
 })
 return points
}
export function project(p:Point){return [(p.longitude+180)/360,(1-Math.asinh(Math.tan(p.latitude*Math.PI/180))/Math.PI)/2]}
export async function heights(points:Point[],smooth:string,signal:AbortSignal){
 const a=points.map(p=>({...p})),tiles=new Map<string,Point[]>()
 for(const p of a)if(p.raw_elevation==null){
  const key=project(p).map(v=>Math.floor(v*8192)).join('/')
  if(!tiles.has(key))tiles.set(key,[])
  tiles.get(key)!.push(p)
 }
 if(tiles.size>60)throw Error('缺失高程范围过大，请导入带海拔文件')
 for(const [key,list] of tiles){
  const res=await fetch('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/13/'+key+'.png',{signal,credentials:'omit'})
  if(!res.ok)throw Error('高程数据不可用，请重试或导入带海拔文件')
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256
  const t=canvas.getContext('2d')!,img=await createImageBitmap(await res.blob())
  t.drawImage(img,0,0);img.close()
  const pixels=t.getImageData(0,0,256,256).data
  for(const p of list){
   const [x,y]=project(p).map(v=>Math.floor((v*8192%1)*256)),i=4*(256*y+x)
   const h=pixels[i]*256+pixels[i+1]+pixels[i+2]/256-32768
   if(!Number.isFinite(h)||h< -500||h>9000)throw Error('地形高程异常')
   p.raw_elevation=h
  }
 }
 let z=a.map(p=>p.raw_elevation!)
 for(const n of smooth==='标准'?[6,5]:smooth==='增强'?[10,7]:[]){
  z=z.map((_,i)=>{const chunk=z.slice(Math.max(0,i-n),i+n+1);return chunk.reduce((s,v)=>s+v,0)/chunk.length})
 }
 return a.map((p,i)=>({...p,elevation:+z[i].toFixed(2)}))
}
export function at(a:Point[],s:number){
 let l=0,r=a.length-1
 while(r-l>1){const i=(l+r)>>1;if(a[i].meters<=s)l=i;else r=i}
 const p=a[l],q=a[r],t=(s-p.meters)/(q.meters-p.meters)
 return {...p,longitude:p.longitude+t*(q.longitude-p.longitude),latitude:p.latitude+t*(q.latitude-p.latitude),elevation:p.elevation!+t*(q.elevation!-p.elevation!)}
}
export function segments(a:Point[],step:number){
 if(a.length<2||!step||a.some(p=>p.elevation==null))return []
 const length=a[a.length-1].meters
 return Array.from({length:Math.ceil(length/step)},(_,i)=>{
  const start=i*step,end=Math.min(length,start+step),from=at(a,start).elevation,to=at(a,end).elevation
  const grade=Math.round(10000*(to-from)/(end-start))/100
  return {start,end,from,to,grade,type:Math.abs(grade)<.5?'平缓':grade>0?'上坡':'下坡'}
 })
}
export const bostonMarkers:Marker[]=['霍普金顿起点','弗雷明汉','内蒂克','韦尔斯利学院','牛顿丘陵','心碎坡','肯莫尔广场附近','博伊尔斯顿街终点'].map((name,i)=>({
 name,start:[0,6300,14500,20500,25700,32600,39000,42195][i],end:[0,6300,15000,20500,33500,33300,39000,42195][i],
 type:['起点','地标','平缓段','观赛点','爬坡段','爬坡段','地标','终点'][i],images:[],
 note:['从 Main Street 出发','沿 135 号公路向东','观察平缓路段','临近半程加油区','连续起伏的牛顿丘陵','牛顿丘陵最后一段代表性爬坡，越过坡顶后向城区下降','向波士顿城区前进','在科普利广场附近完赛'][i]
}))
