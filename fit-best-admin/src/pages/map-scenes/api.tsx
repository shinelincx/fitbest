import { Image, type ImageProps } from 'antd'
import {createContext,useContext,useRef,useEffect,useState} from 'react'
import http from '@/api/http'

export type ContentItem = {
  id:string; kind:string; revision:number; published_revision:number|null; status:string; payload:Record<string,any>
}
const base='/admin/system/map-scenes/'
export function request<T>(path:string,body?:unknown) {
  return body ? http.post<T>(base+path,body,{timeout:60000}) : http.get<T>(base+path,{timeout:30000})
}

// The library also contains unpublished photos. Keep the admin token out of URLs.
export const PublicMap=createContext(false)
export function SceneImage({src,...props}:ImageProps) {
  const [url,setUrl]=useState<string>()
  const isPublic=useContext(PublicMap)
  const target=useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    const node=target.current
    if(isPublic || !node || !src?.startsWith('/api/v1/map-scenes/assets/')) return
    const controller=new AbortController()
    let objectUrl:string|undefined
    setUrl(undefined)
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return
      observer.disconnect()
      http.get<Blob>(base+src.slice('/api/v1/map-scenes/'.length),{responseType:'blob',signal:controller.signal,showErrorToast:false})
        .then(blob=>{if(!controller.signal.aborted){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl)}})
        .catch(()=>{})
    },{rootMargin:'200px'})
    observer.observe(node)
    return ()=>{observer.disconnect();controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl)}
  },[src,isPublic])
  if(isPublic)return <Image {...props} src={src}/>
  return <span ref={target} style={{display:'inline-block',minHeight:42,width:props.width}}>
    {url?<Image {...props} src={url}/>:<span>图片</span>}
  </span>
}
