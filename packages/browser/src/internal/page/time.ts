/**
 * The clock that stamps all that happens on a page: the computer's, but it never goes back. Where that one is set back, this
 * one goes on from where it was, so nothing seems to come before what it followed.
 */
import * as Clock from "effect/Clock"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"

/** For the clock of a program, what it said last, and how far it has been set back in all. A test has a clock of its own. */
const told = /*#__PURE__*/ new WeakMap<Clock.Clock, { readonly last: number; readonly back: number }>()

export const millis: Effect.Effect<number> = /*#__PURE__*/ Clock.clockWith((clock) =>
  Effect.sync(() => {
    const now = clock.currentTimeMillisUnsafe()
    const { back, last } = told.get(clock) ?? { back: 0, last: now }
    const behind = back + Math.max(0, last - now)
    told.set(clock, { last: now, back: behind })
    return now + behind
  })
)
export const now: Effect.Effect<DateTime.Utc> = /*#__PURE__*/ Effect.map(millis, (at) => DateTime.makeUnsafe(at))
