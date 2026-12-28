import {Form, Select} from 'antd'
import {useEffect,useState} from 'react'
import {request} from './api'
type Choice={label:string;value:string}
let choices:Promise<Record<string,Choice[]>>|undefined
function Field({field,kind,label,multi=false}:{field:string;kind:string;label:string;multi?:boolean}){
  const [items,set]=useState<Choice[]>([])
  const form=Form.useFormInstance()
  const code=multi?'tag_codes':field+'_code'
  useEffect(()=>{
    choices??=request<Record<string,Choice[]>>('dictionaries')
    choices.then(x=>set(x[kind])).catch(()=>{choices=undefined})
  },[kind])
  return <>
    <Form.Item name={code} hidden><Select mode={multi?'multiple':undefined}/></Form.Item>
    <Form.Item label={label} name={field} rules={multi?undefined:[{required:true}]}>
      <Select mode={multi?'multiple':undefined} options={items.map(i=>({label:i.label,value:i.label}))}
        onChange={value=>{
          const lookup=(v:string)=>items.find(i=>i.label===v)?.value
          form.setFieldValue(code,multi?value.map(lookup):lookup(value))
        }}/>
    </Form.Item>
  </>
}
export default function DictionaryField(props:{field:string;kind:string;label?:string;current?:unknown;open:boolean}){
  return <Field {...props} label={props.label??'难度'}/>
}
export function RouteTagChoice(_:{form:unknown;open:boolean;current?:unknown}){return <Field field="tags" kind="route_scene_tag" label="路线标签" multi/>}
