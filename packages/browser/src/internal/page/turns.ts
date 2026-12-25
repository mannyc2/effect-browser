/** Who acts when. Acts take turns on a page, and one who holds the browser keeps all others from beginning. */
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Latch from "effect/Latch"
import type * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import type { PageError } from "../../PageError.ts"
import type { Act } from "./actTypes.ts"
import type { Tab } from "./pageTypes.ts"

/** What stands around a program's acts, innermost first. */
export type Hook = (perform: Effect.Effect<void, PageError>, act: Act, page: Tab) => Effect.Effect<void, PageError>
export const Hooks = /*#__PURE__*/ Context.Reference<ReadonlyArray<Hook>>("effect-browser/internal/Hooks", {
  defaultValue: () => []
})

/** The keys that `Page.holding` keeps down. */
export const Held = /*#__PURE__*/ Context.Reference<ReadonlyArray<string>>("effect-browser/internal/Held", {
  defaultValue: () => []
})

/** The turns this fiber has already, so that a guard's own acts and reads don't wait for the act it judges. */
export const Own = /*#__PURE__*/ Context.Reference<ReadonlySet<unknown>>("effect-browser/internal/Own", {
  defaultValue: () => new Set()
})
export const owning = (...turns: ReadonlyArray<unknown>) => <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.updateService(effect, Own, (own) => new Set([...own, ...turns]))

const EVERYONE = 1_000_000

/** Keeps a whole browser's acts from beginning while someone holds it. */
export interface Gate {
  readonly hold: Effect.Effect<void, never, Scope.Scope>
  readonly pass: <A, E, R>(act: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
}
export const makeGate: Effect.Effect<Gate> = /*#__PURE__*/ Effect.sync(() => {
  const open = Latch.makeUnsafe(true)
  const acting = Semaphore.makeUnsafe(EVERYONE)
  let holders = 0
  return {
    hold: Effect.acquireRelease(
      Effect.suspend(() => {
        holders++
        open.closeUnsafe()
        return acting.take(EVERYONE)
      }),
      () =>
        Effect.andThen(
          acting.release(EVERYONE),
          Effect.sync(() => {
            if (--holders === 0) open.openUnsafe()
          })
        )
    ),
    pass: (act) => open.whenOpen(acting.withPermit(act))
  }
})

/** The turns of one page. */
export interface Turns {
  /** Runs an act once those asked before it are over. */
  readonly act: <A, E, R>(whole: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  /** Waits until the acts asked so far are over. */
  readonly acted: Effect.Effect<void>
}
export const makeTurns = (gate: Gate): Turns => {
  const turn = Semaphore.makeUnsafe(1)
  let last: Effect.Effect<void> = Effect.void
  const inTurn = <A, E, R>(whole: Effect.Effect<A, E, R>) =>
    Effect.suspend(() => {
      const done = Deferred.makeUnsafe<void>()
      last = Deferred.await(done)
      return Effect.ensuring(
        turn.withPermit(owning(turn, gate.hold)(whole)),
        Deferred.succeed(done, undefined)
      )
    })
  return {
    act: (whole) =>
      Effect.flatMap(Own, (own) => {
        if (own.has(turn)) return whole
        return own.has(gate.hold) ? inTurn(whole) : gate.pass(inTurn(whole))
      }),
    acted: Effect.flatMap(Own, (own) => own.has(turn) ? Effect.void : last)
  }
}
