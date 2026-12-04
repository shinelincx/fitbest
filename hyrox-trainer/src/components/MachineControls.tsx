import { useRef, useState } from 'react'
import { TrainingStepButton } from '../../../fit-best-trainer/src/components/TrainingStepButton'
import type { ControlField } from '../context/DeviceContext'
import { SlidersHorizontal, X } from 'lucide-react'
import { useDevices, type DeviceType } from '../context/DeviceContext'

export default function MachineControls({ type }: { type: DeviceType }) {
  const { devices, adjust } = useDevices()
  const device = devices[type]
  const dialog = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState<{ field: ControlField; value: number } | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const fields: ControlField[] = type === 'treadmill' ? ['speed', 'incline'] : ['bike', 'ski', 'rower'].includes(type) ? ['resistance'] : []
  async function commit(field: ControlField, value: number) {
    setBusy(true)
    setMessage('')
    setPreview({ field, value })
    try { await adjust(type, field, value) }
    catch (error) { setMessage(error instanceof Error ? error.message : '调节失败，请重试') }
    finally { setBusy(false); setPreview(null) }
  }
  return <>
    <div className="pointer-events-none fixed inset-x-0 bottom-28 z-30 mx-auto flex max-w-[430px] justify-end px-4 hd:max-w-[1280px]">
      <button type="button" aria-haspopup="dialog" onClick={() => {
      setPreview(null); setMessage(''); dialog.current?.showModal()
    }} className="pointer-events-auto flex items-center gap-2 rounded-full border border-primary/40 bg-surface px-4 py-3 text-sm font-semibold text-primary shadow-lg">
      <SlidersHorizontal size={17} />器械控制
    </button>
    </div>
    <dialog ref={dialog} aria-labelledby="machine-control-title" className="fixed inset-0 m-auto w-[90%] max-w-sm rounded-2xl border border-border bg-surface p-5 text-text backdrop:bg-black/60">
      <header className="flex items-center justify-between"><h2 id="machine-control-title" className="text-lg font-bold">器械控制</h2>
        <button aria-label="关闭" onClick={() => dialog.current?.close()} className="p-2"><X size={20} /></button></header>
      <p className="my-3 text-sm text-text-sub">{device.name}</p>
      {!device.connected ? <p>请先连接当前赛段的器械。</p> : !fields.length ? <p>当前器械没有可调项目。</p> : fields.map(field => {
        const range = device.ranges[field]
        const current = device.metrics[field]
        const label = { speed: '速度', incline: '坡度', resistance: '阻力' }[field]
        const unit = { speed: 'km/h', incline: '%', resistance: '档' }[field]
        const step = range?.step ?? 1
        function button(direction: number) {
          const min = range?.min ?? 0
          const target = Number((min + (Math.round(((current ?? min) - min) / step) + direction) * step).toFixed(2))
          return <TrainingStepButton label={(direction < 0 ? '降低' : '提高') + label} direction={direction}
            step={step} target={target} min={min} max={range?.max ?? 0}
            disabled={busy || !device.running || !range || current === undefined || (type === 'treadmill' && !device.metrics.speed) || target < min || target > range.max}
            onPreview={value => setPreview(value === null ? null : { field, value })}
            onCommit={value => void commit(field, value)} />
        }
        return <section key={field} className="mt-3 rounded-xl bg-surface-2 p-3">
          <div className="flex items-baseline justify-between"><strong>{label}</strong><small className="text-text-sub">{range ? `${range.min}–${range.max} ${unit}` : '暂无可调范围'}</small></div>
          <div className="mt-2 grid grid-cols-[auto_1fr_auto] items-center text-center">
            {button(-1)}
            <div><small className="block text-text-sub">当前{label}</small><strong className="text-xl tabular-nums">{current ?? '—'}</strong> <small>{unit}</small>
            {preview?.field === field && <p role="status" className="text-xs text-primary">调节中 · {preview.value} {unit}</p>}</div>
            {button(1)}
          </div>
        </section>
      })}
      {message && <p role="status" className="mt-3 text-sm">{message}</p>}
    </dialog>
  </>
}
