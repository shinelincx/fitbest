import { useRef, useState } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import { useDevices, type DeviceType } from '../context/DeviceContext'

export default function MachineControls({ type }: { type: DeviceType }) {
  const { devices, adjust } = useDevices()
  const device = devices[type]
  const dialog = useRef<HTMLDialogElement>(null)
  const [target, setTarget] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const label = type === 'treadmill' ? '坡度（%）' : '阻力档位'
  return <>
    <div className="pointer-events-none fixed inset-x-0 bottom-28 z-30 mx-auto flex max-w-[430px] justify-end px-4 hd:max-w-[1280px]">
      <button type="button" aria-haspopup="dialog" onClick={() => {
      setTarget(''); setMessage(''); dialog.current?.showModal()
    }} className="pointer-events-auto flex items-center gap-2 rounded-full border border-primary/40 bg-surface px-4 py-3 text-sm font-semibold text-primary shadow-lg">
      <SlidersHorizontal size={17} />器械控制
    </button>
    </div>
    <dialog ref={dialog} aria-labelledby="machine-control-title" className="fixed inset-0 m-auto w-[90%] max-w-sm rounded-2xl border border-border bg-surface p-5 text-text backdrop:bg-black/60">
      <header className="flex items-center justify-between"><h2 id="machine-control-title" className="text-lg font-bold">器械控制</h2>
        <button aria-label="关闭" onClick={() => dialog.current?.close()} className="p-2"><X size={20} /></button></header>
      <p className="my-3 text-sm text-text-sub">{device.name}</p>
      {!device.connected ? <p>请先连接当前赛段的器械。</p> : !device.range ? <p>当前器械尚未提供可调范围。</p> :
        <form className="space-y-3" onSubmit={async event => {
          event.preventDefault()
          if (busy || !target.trim()) return
          setBusy(true); setMessage('')
          try { await adjust(type, Number(target)); setMessage('调节指令已发送') }
          catch (error) { setMessage(error instanceof Error ? error.message : '调节失败，请重试') }
          finally { setBusy(false) }
        }}>
          <label className="block text-sm">{label} · {device.range.min}–{device.range.max}
            <input required type="number" min={device.range.min} max={device.range.max} step={device.range.step || 1} value={target}
              onChange={event => setTarget(event.target.value)} placeholder="输入目标值" className="mt-2 block w-full rounded-lg border border-border bg-bg p-3 text-base" /></label>
          <button disabled={busy || !device.running || !target.trim()} className="w-full rounded-lg bg-primary py-3 font-semibold text-bg disabled:opacity-50">{device.running ? '确认调节' : '开始训练后可调节'}</button>
        </form>}
      {message && <p role="status" className="mt-3 text-sm">{message}</p>}
    </dialog>
  </>
}
