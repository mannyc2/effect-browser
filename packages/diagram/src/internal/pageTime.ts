/**
 * The page's own time, which a film holds and moves on. These functions run in the page's world and are sent there as
 * source, so each has only its arguments and the page's globals.
 *
 * Once held, the page's timers, animation frames, clock and dates, and its CSS and Web Animations go on only when told.
 * The network, workers, media, other frames, `requestIdleCallback` and `MessageChannel` keep real time.
 */

/** What `install` leaves in the page. Its times are milliseconds since the hold. */
interface PageTime {
  /** Stops the page where it is, which is this long after the hold. Says whether the page began without this clock. */
  readonly hold: (time: number) => boolean
  /** Lets the page go on until then. Says `false` where it isn't held. */
  readonly step: (time: number) => Promise<boolean>
  readonly release: (time: number) => void
  readonly now: (time: number) => number
}
interface Timer {
  readonly run: () => void
  readonly every: number | undefined
  due: number
  real?: number
}

/** Asks the clock of this document. */
export const ask = (what: keyof PageTime, time: number): unknown => {
  const clock: PageTime = Reflect.get(window, "effectBrowserPageTime")
  return clock[what](time)
}

/** Puts the clock in a document. Until it is held, the page has real time by it. */
export const install = (isLate: boolean): void => {
  const name = "effectBrowserPageTime"
  if (window !== window.top || Reflect.has(window, name)) return
  const RealDate = Date
  const realDate = Date.now.bind(Date)
  const real = performance.now.bind(performance)
  const later = window.setTimeout.bind(window)
  const clearReal = window.clearTimeout.bind(window)
  const nextFrame = window.requestAnimationFrame.bind(window)
  const cancelReal = window.cancelAnimationFrame.bind(window)

  const timers = new Map<number, Timer>()
  const frames = new Map<number, FrameRequestCallback>()
  const animations = new Set<Animation>()
  /** Far from the browser's own numbers, some of which the page may have already. */
  let last = 2 ** 30
  let isHeld = false
  /** The page's time while it is held, and what it was at the hold. */
  let at = 0
  let start = 0
  /** How far the page is from real time once it has been held. */
  let behind = 0
  /** The date at the page's time 0. */
  let epoch = 0
  const now = () => isHeld ? at : real() + behind
  const today = () => Math.floor(isHeld ? epoch + at : realDate() + behind)

  const fire = (id: number, timer: Timer) => {
    if (timer.every === undefined) timers.delete(id)
    else {
      timer.due = Math.max(timer.due + timer.every, now())
      arm(id, timer)
    }
    timer.run()
  }
  const arm = (id: number, timer: Timer) => {
    if (!isHeld) timer.real = later(() => fire(id, timer), timer.due - now())
  }
  const schedule = (repeats: boolean) => (run: TimerHandler, wait?: number, ...args: Array<unknown>) => {
    // One that sets itself again at once would never let a step end.
    const millis = Math.max(1, Number(wait) || 0)
    const timer: Timer = {
      // A page may give its source instead of a function.
      run: () => typeof run === "function" ? Reflect.apply(run, window, args) : later(run),
      every: repeats ? millis : undefined,
      due: now() + millis
    }
    timers.set(++last, timer)
    arm(last, timer)
    return last
  }
  const clear = (id: number) => {
    clearReal(timers.get(id)?.real ?? id)
    timers.delete(id)
  }
  const runFrame = (id: number, time: number) => {
    const run = frames.get(id)
    frames.delete(id)
    run?.(time)
  }
  const askFrame = (id: number) =>
    nextFrame((time) => {
      if (!isHeld) runFrame(id, time + behind)
    })

  /** Stops what moves. What `isNew` since the last look has only just begun. */
  const stopMoving = (isNew: boolean) => {
    // A test's page has none.
    for (const animation of document.getAnimations?.() ?? []) {
      if (animation.playState !== "running" || animation.timeline !== document.timeline) continue
      animation.pause()
      if (isNew && !animations.has(animation)) animation.currentTime = 0
      animations.add(animation)
    }
  }
  const reach = (time: number) => {
    stopMoving(true)
    for (const animation of animations) {
      const moved = Number(animation.currentTime) + (time - at) * animation.playbackRate
      const isOver = animation.playbackRate < 0
        ? moved <= 0
        : moved >= Number(animation.effect?.getComputedTiming().endTime)
      // The page may have ended or stopped it itself.
      if (animation.playState !== "paused") animations.delete(animation)
      else if (!isOver) animation.currentTime = moved
      else if (animations.delete(animation)) animation.finish()
    }
    at = time
  }
  /** One that throws keeps no other from its turn. Then promises, and what they lead to, get theirs. */
  const attempt = async (run: () => void) => {
    try {
      run()
    } catch (error) {
      reportError(error)
    }
    await new Promise<void>((done) => {
      later(done)
    })
  }

  const clock: PageTime = {
    hold: (time) => {
      if (!isHeld) {
        // Whole, so that a timer and a step to the same time meet.
        at = Math.ceil(now())
        epoch = realDate() + behind - at
        isHeld = true
        for (const timer of timers.values()) clearReal(timer.real)
        stopMoving(false)
      }
      start = at - time
      return isLate
    },
    step: async (time) => {
      if (!isHeld) return false
      for (;;) {
        const [next] = [...timers].filter(([, { due }]) => due <= start + time).sort(([, a], [, b]) => a.due - b.due)
        if (next === undefined) break
        reach(Math.max(at, next[1].due))
        await attempt(() => fire(...next))
      }
      reach(Math.max(at, start + time))
      for (const id of [...frames.keys()]) await attempt(() => runFrame(id, at))
      stopMoving(true)
      return true
    },
    release: () => {
      if (!isHeld) return
      behind = at - real()
      isHeld = false
      for (const [id, timer] of timers) arm(id, timer)
      for (const id of frames.keys()) askFrame(id)
      for (const animation of animations) if (animation.playState === "paused") animation.play()
      animations.clear()
    },
    now: () => isHeld ? at - start : now()
  }
  Object.defineProperty(window, name, { value: clock })
  Object.assign(window, {
    setTimeout: schedule(false),
    setInterval: schedule(true),
    clearTimeout: clear,
    clearInterval: clear,
    requestAnimationFrame: (run: FrameRequestCallback) => {
      frames.set(++last, run)
      askFrame(last)
      return last
    },
    cancelAnimationFrame: (id: number) => {
      frames.delete(id)
      cancelReal(id)
    },
    Date: new Proxy(RealDate, {
      apply: () => new RealDate(today()).toString(),
      construct: (target, args, made) => Reflect.construct(target, args.length === 0 ? [today()] : args, made)
    }),
    // Not changed itself: a test's page has its program's own.
    performance: new Proxy(performance, {
      get: (target, key) => {
        const value: unknown = key === "now" ? now : Reflect.get(target, key)
        return typeof value === "function" ? value.bind(target) : value
      }
    })
  })
  RealDate.now = today
  RealDate.prototype.constructor = Date
}
