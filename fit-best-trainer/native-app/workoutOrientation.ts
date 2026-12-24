type Size = { width: number; height: number }
type Workout = { active: boolean; countdown: number; waitingForStart: boolean }
type Direction = 'portrait' | 'landscape' | 'default'

export function showWorkoutConsole(workout: Workout, expired: boolean) {
  return !expired && (workout.active || workout.countdown > 0 || workout.waitingForStart)
}

// Use the whole screen in logical pixels. A narrow split-screen window on a
// tablet, or a keyboard reducing the window height, must not change the policy.
export function isPhoneScreen(screen: Size, isPad: boolean) {
  const shortest = Math.min(screen.width, screen.height)
  return !isPad && shortest > 0 && shortest < 600
}

export function shouldWaitForPortrait(wasVisible: boolean, visible: boolean, phone: boolean, window: Size) {
  return wasVisible && !visible && phone && window.width > window.height
}

// Serialize native calls. If another screen takes over before an enqueued
// request has started, only the newest request should reach the OS.
export function createOrientationController(lock: (direction: Direction) => Promise<void>) {
  let phone = false
  let workout: symbol | undefined
  let revision = 0
  let pending = Promise.resolve()

  function request() {
    const version = ++revision
    pending = pending.then(async () => {
      if (version !== revision) return
      await lock(workout ? 'landscape' : phone ? 'portrait' : 'default')
    }).catch(error => console.warn('无法切换屏幕方向', error))
  }

  return {
    refresh(isPhone: boolean) {
      phone = isPhone
      request()
    },
    enterWorkout() {
      const owner = Symbol()
      workout = owner
      request()
      return () => {
        if (workout !== owner) return
        workout = undefined
        request()
      }
    },
  }
}
