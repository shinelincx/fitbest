import { useEffect, useRef } from 'react'
import { View } from 'react-native-web'
import { useTrainingStepHold } from '../hooks/useTrainingStepHold'

type Props = Parameters<typeof useTrainingStepHold>[0] & { label: string }

export function TrainingStepButton({ label, ...options }: Props) {
  const button = useRef<HTMLButtonElement>(null)
  const pointer = useRef<number | null>(null)
  const { start, cancel, finish, commit } = useTrainingStepHold(options)

  useEffect(() => {
    const element = button.current
    const preventSelection = (event: Event) => event.preventDefault()
    const abort = () => {
      pointer.current = null
      cancel()
    }
    element?.addEventListener('touchstart', preventSelection, { passive: false })
    element?.addEventListener('selectstart', preventSelection)
    window.addEventListener('blur', abort)
    document.addEventListener('visibilitychange', abort)
    return () => {
      element?.removeEventListener('touchstart', preventSelection)
      element?.removeEventListener('selectstart', preventSelection)
      window.removeEventListener('blur', abort)
      document.removeEventListener('visibilitychange', abort)
    }
  }, [])

  return <button ref={button} type="button" aria-label={label} disabled={options.disabled}
    className="grid h-11 min-w-11 touch-none select-none place-items-center rounded-md bg-text px-1 text-bg disabled:opacity-30"
    onContextMenu={event => event.preventDefault()}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0 || pointer.current !== null) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      pointer.current = event.pointerId
      start()
    }}
    onPointerMove={event => {
      if (pointer.current !== event.pointerId) return
      const box = event.currentTarget.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) cancel()
    }}
    onPointerUp={event => {
      if (pointer.current !== event.pointerId) return
      pointer.current = null
      finish()
    }}
    onPointerCancel={() => { pointer.current = null; cancel() }}
    onLostPointerCapture={() => { pointer.current = null; cancel() }}
    onClick={event => { if (event.detail === 0) commit(options.target) }}>
    <View aria-hidden={true} pointerEvents="none" style={{ width: 16, height: 16 }}>
      <View style={{ position: 'absolute', left: 0, top: 7, width: 16, height: 2, borderRadius: 1, backgroundColor: 'currentColor' }} />
      {options.direction > 0 && <View style={{ position: 'absolute', left: 7, top: 0, width: 2, height: 16, borderRadius: 1, backgroundColor: 'currentColor' }} />}
    </View>
  </button>
}
