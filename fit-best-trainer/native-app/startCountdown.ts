// Do not issue delayed device commands after the user leaves the foreground.
export function startCountdown(signal: AbortSignal, show: (remaining: number) => void): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false)
  return new Promise(resolve => {
    let remaining = 3
    const timer = setInterval(() => {
      remaining--
      if (remaining === 0) finish(true)
      else show(remaining)
    }, 1000)
    const cancel = () => finish(false)
    function finish(completed: boolean) {
      clearInterval(timer)
      signal.removeEventListener('abort', cancel)
      show(0)
      resolve(completed)
    }
    signal.addEventListener('abort', cancel)
    show(remaining)
  })
}
