import { Button, Card, Checkbox, Form, InputNumber, Select, Space } from 'antd';
type ContentItem = { id:string; published_revision:number; payload:{name:string} };

const options = (values: Record<string, string>) => Object.entries(values).map(([value, label]) => ({ value, label }));
const required = [{ required: true, message: '请填写此项' }];
const formats = { continuous: '持续训练', interval: '间歇训练', free: '自由训练' };
const sports = { running: '跑步', walking: '走步', cycling: '骑行', rowing: '划船', elliptical: '椭圆机', timed:'定时间歇' };
const phases = { warmup: '热身', work: '主练', recovery: '恢复', cooldown: '冷身' };
const loads = { choose: '训练时选重', bodyweight: '自重', kg: '重量（kg）', level: '阻力档位', assistance_kg: '辅助重量（kg）' };
const bases = { total: '总重', per_side: '单侧', per_item: '单只' };
const intensity: Record<string, string> = { speed_kmh: '速度（km/h）', pace_s_km: '配速（秒/公里）', pace_s_500m: '配速（秒/500 米）', power_w: '功率（W）', cadence_rpm: '踏频（rpm）', stroke_rate: '划频（次/分钟）', incline_pct: '坡度（%）', level: '阻力档位' };
const sportMetrics: Record<string,string[]> = {
  running: ['speed_kmh','pace_s_km','incline_pct'], walking: ['speed_kmh','pace_s_km','incline_pct'],
  cycling: ['power_w','cadence_rpm','level','speed_kmh'], rowing: ['pace_s_500m','power_w','stroke_rate','level'],
  elliptical: ['level','cadence_rpm','speed_kmh'],
};
const newSet = { by: 'reps', min_reps: 8, max_reps: 12, rest_seconds: 90, load: { kind: 'choose' } };

export function structuredValues(values: any, form: ReturnType<typeof Form.useForm>[0]) {
  if (values.training_category === 'strength') {
    const exercise = form.getFieldValue('exercise');
    return { ...values, exercise_id: exercise.split('/')[0], exercise_revision: Number(exercise.split('/')[1]) };
  }
  return {
    ...values,
    repeats: values.mode_type === 'interval' ? values.repeats : 1,
    stages: values.mode_type === 'free' ? [] : (values.stages || []).map((stage: any) => ({
      ...stage,
      intensity: stage.intensity?.metric ? { ...stage.intensity, max: stage.intensity.max ?? stage.intensity.min } : undefined,
    })),
  };
}

function NumberField({name,label,min=0,max,decimal=false,optional=false}:{
  name: (string|number)[]; label:string; min?:number; max:number; decimal?:boolean; optional?:boolean;
}) {
  return <Form.Item name={name} label={label} rules={optional ? undefined : required}>
    <InputNumber min={min} max={max} precision={decimal ? 3 : 0}/>
  </Form.Item>;
}

export default function StructuredModeFields({ exercises }: { exercises: ContentItem[] }) {
  const form = Form.useFormInstance();
  const category = Form.useWatch('training_category',form);
  const sport = Form.useWatch('sport',form) || 'running';
  const format = Form.useWatch('mode_type',form);
  const stages = Form.useWatch('stages',form) || [];
  const sets = Form.useWatch('sets',form) || [];
  return <>
    <Form.Item name="public_visible" valuePropName="checked"><Checkbox>允许在公开器械目录展示</Checkbox></Form.Item>
    {category === 'strength' ? <>
      <Form.Item name="exercise" label="已发布动作" rules={required}>
        <Select showSearch optionFilterProp="label" options={exercises.filter(item => item.published_revision).map(item => ({
          value: `${item.id}/${item.published_revision}`, label: `${item.payload.name} · v${item.published_revision}`,
        }))}/>
      </Form.Item>
      <Form.List name="sets" rules={[{validator: async (_, rows) => {
        if (!rows?.length) throw new Error('请添加至少一组');
      }}]}>{(fields, {add,remove}, {errors}) => <>
        {fields.map(({key,name},index) => {
          const set = sets[name] || newSet;
          return <Card key={key} size="small" title={`第 ${index+1} 组`} style={{marginBottom:12}}
            extra={<Button onClick={()=>remove(name)}>删除</Button>}>
            <Space wrap align="start">
              <Form.Item name={[name,'by']} label="训练量" rules={required}><Select options={options({reps:'次数',time:'保持时长'})}/></Form.Item>
              {set.by === 'time' ? <NumberField name={[name,'seconds']} label="保持（秒）" min={1} max={3600}/> : <>
                <NumberField name={[name,'min_reps']} label="最少次数" min={1} max={1000}/>
                <NumberField name={[name,'max_reps']} label="最多次数" min={1} max={1000}/>
              </>}
              <NumberField name={[name,'rest_seconds']} label="组间休息（秒）" max={3600}/>
              <Form.Item name={[name,'load','kind']} label="负荷类型" rules={required}><Select options={options(loads)}/></Form.Item>
              {['kg','level','assistance_kg'].includes(set.load?.kind) &&
                <NumberField name={[name,'load','value']} label={loads[set.load.kind as keyof typeof loads]} max={set.load.kind==='level'?1000:2000} decimal={set.load.kind!=='level'} optional/>}
              {set.load?.kind==='kg' &&
                <Form.Item name={[name,'load','basis']} label="重量口径" rules={required}><Select options={options(bases)}/></Form.Item>}
            </Space>
          </Card>;
        })}
        <Form.ErrorList errors={errors}/>
        <Button disabled={fields.length>=100} onClick={() => {
          const template = sets[sets.length-1] || newSet;
          add({...template,load:{...template.load}});
        }}>添加同配置组</Button>
      </>}</Form.List>
    </> : <>
      <Space wrap align="start">
        <Form.Item name="sport" label="运动项目"><Select disabled options={options(sports)}/></Form.Item>
        <Form.Item name="mode_type" label="编排方式" rules={required}><Select options={options(formats)}/></Form.Item>
        {format==='interval' && <NumberField name={['repeats']} label="阶段序列重复次数" min={1} max={100}/>}
      </Space>
      {format!=='free' && <Form.List name="stages" rules={[{validator: async (_,rows) => {
        if ((rows?.length || 0)<(format==='interval'?2:1)) throw new Error(format==='interval'?'间歇需要至少两个阶段':'请添加至少一个阶段');
      }}]}>{(fields,{add,remove,move},{errors}) => <>
        {fields.map(({key,name},index) => {
          const stage=stages[name];
          return <Card key={key} size="small" title={`阶段 ${index+1}`} style={{marginBottom:12}} extra={<Space>
            <Button disabled={index===0} onClick={()=>move(index,index-1)}>上移</Button>
            <Button disabled={index===fields.length-1} onClick={()=>move(index,index+1)}>下移</Button>
            <Button onClick={()=>remove(name)}>删除</Button>
          </Space>}>
            <Space wrap align="start">
              <Form.Item name={[name,'phase']} label="阶段用途" rules={required}><Select options={options(phases)}/></Form.Item>
              <Form.Item name={[name,'by']} label="完成条件" rules={required}><Select options={options({time:'时长',distance:'距离'})}/></Form.Item>
              <NumberField name={[name,'target']} label={stage?.by==='distance'?'距离（米）':'时长（秒）'} min={1} max={stage?.by==='distance'?1000000:86400}/>
              <Form.Item name={[name,'intensity','metric']} label="强度提示"><Select allowClear style={{minWidth:170}}
                options={(sportMetrics[sport]||[]).map(value=>({value,label:intensity[value]}))}/></Form.Item>
              {stage?.intensity?.metric && <>
                <NumberField name={[name,'intensity','min']} label="强度目标／下限" max={7200} decimal/>
                <NumberField name={[name,'intensity','max']} label="强度上限（可选）" max={7200} decimal optional/>
              </>}
            </Space>
          </Card>;
        })}
        <Form.ErrorList errors={errors}/>
        <Button disabled={fields.length>=100} onClick={()=>add({phase:'work',by:'time',target:60})}>添加阶段</Button>
      </>}</Form.List>}
    </>}
  </>;
}

export function structuredPreview(payload: any) {
  if (payload.training_category==='strength') return <>
    <p>{payload.exercise_name} · {payload.sets.length} 组</p>
    <ol>{payload.sets.map((set:any,index:number)=><li key={index}>
      {set.by==='time'?`${set.seconds} 秒`:`${set.min_reps}–${set.max_reps} 次`} · {loads[set.load.kind as keyof typeof loads]}
      {set.load.value!=null&&` ${set.load.value}`}{set.load.basis&&` · ${bases[set.load.basis as keyof typeof bases]}`}
      {index+1<payload.sets.length&&` · 休息 ${set.rest_seconds} 秒`}
    </li>)}</ol>
  </>;
  return <>
    <p>{sports[payload.sport as keyof typeof sports]} · {formats[payload.mode_type as keyof typeof formats]}
      {payload.repeats>1&&` · 重复 ${payload.repeats} 轮`}</p>
    <p>{[payload.duration_seconds>0&&`定时段 ${payload.duration_seconds} 秒`,payload.distance_meters>0&&`定距段 ${payload.distance_meters} 米`].filter(Boolean).join(' + ') || '由用户结束'}</p>
    <ol>{payload.stages.map((stage:any,index:number)=><li key={index}>
      {phases[stage.phase as keyof typeof phases]} · {stage.target} {stage.by==='distance'?'米':'秒'}
      {stage.intensity&&` · ${intensity[stage.intensity.metric]} ${stage.intensity.min}${stage.intensity.max===stage.intensity.min?'':`–${stage.intensity.max}`}`}
    </li>)}</ol>
  </>;
}
