import { useLayoutEffect, useRef } from 'react'

interface Options {
  direction: number
  target: number
  step: number
  min: number
  max: number
  disabled: boolean
  onPreview: (value: number | null) => void
  onCommit: (value: number) => void
}

export function useTrainingStepHold(options: Options) {
  const latest = useRef(options)
  const value = useRef<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  function cancel() {
    clearTimeout(timer.current)
    if (value.current === null) return
    value.current = null
    latest.current.onPreview(null)
  }

  useLayoutEffect(() => {
    latest.current = options
  })

  useLayoutEffect(() => {
    return cancel
  }, [options.disabled, options.direction, options.step, options.min, options.max])

  function start() {
    const { disabled, target, min, max } = latest.current
    if (disabled || value.current !== null || target < min || target > max) return
    value.current = target
    latest.current.onPreview(target)

    function repeat() {
      if (value.current === null) return
      const { direction, step, min, max, onPreview } = latest.current
      const next = Number((value.current + direction * step).toFixed(2))
      if (next < min || next > max) return
      value.current = next
      onPreview(next)
      timer.current = setTimeout(repeat, 160)
    }

    timer.current = setTimeout(repeat, 500)
  }

  function commit(target: number) {
    const { disabled, min, max, onCommit } = latest.current
    if (!disabled && target >= min && target <= max) onCommit(target)
  }

  function finish() {
    const target = value.current
    cancel()
    if (target !== null) commit(target)
  }

  return { start, cancel, finish, commit }
}
