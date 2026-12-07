import { useEffect, useLayoutEffect, useRef } from 'react'

interface Props {
  label: string
  direction: number
  target: number
  step: number
  min: number
  max: number
  disabled: boolean
  onPreview: (value: number | null) => void
  onCommit: (value: number) => void
}

export function TrainingStepButton({ label, direction, target, step, min, max, disabled, onPreview, onCommit }: Props) {

  const button = useRef<HTMLButtonElement>(null)
  const held = useRef<{ pointer: number; value: number } | null>(null)
  const timer = useRef<number | undefined>(undefined)

  function cancel() {
    clearTimeout(timer.current)
    if (held.current) onPreview(null)
    held.current = null

  }

  useLayoutEffect(() => {
    if (disabled) cancel()
  }, [disabled, min, max, step])

  useEffect(() => {
    const element = button.current
    const preventSelection = (event: Event) => event.preventDefault()
    element?.addEventListener('touchstart', preventSelection, { passive: false })
    element?.addEventListener('selectstart', preventSelection)
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      clearTimeout(timer.current)
      if (held.current) onPreview(null)
      held.current = null
      element?.removeEventListener('touchstart', preventSelection)
      element?.removeEventListener('selectstart', preventSelection)
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', cancel)
    }
  }, [])

  return <button ref={button} type="button" aria-label={label} disabled={disabled}
    className="grid h-11 min-w-11 touch-none select-none place-items-center rounded-md bg-text px-1 text-bg disabled:opacity-30"
    onContextMenu={event => event.preventDefault()}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0 || held.current) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      held.current = { pointer: event.pointerId, value: target }
      onPreview(target)
      const repeat = () => {
        if (!held.current) return
        const next = Number((held.current.value + direction * step).toFixed(2))
        if (next < min || next > max) {
          onPreview(held.current.value)
          return
        }
        held.current.value = next
        onPreview(next)
        timer.current = window.setTimeout(repeat, 160)
      }
      timer.current = window.setTimeout(repeat, 500)
    }}
    onPointerMove={event => {
      if (held.current?.pointer !== event.pointerId) return
      const box = event.currentTarget.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) cancel()
    }}
    onPointerUp={event => {
      if (held.current?.pointer !== event.pointerId) return
      const value = held.current.value
      cancel()
      if (!disabled && value >= min && value <= max) onCommit(value)
    }}
    onPointerCancel={cancel} onLostPointerCapture={cancel}
    onClick={event => { if (event.detail === 0 && !disabled) onCommit(target) }}>
    <span aria-hidden="true" className="pointer-events-none relative size-4">
      <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-current" />
      {direction > 0 && <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-current" />}
    </span>
  </button>
}
