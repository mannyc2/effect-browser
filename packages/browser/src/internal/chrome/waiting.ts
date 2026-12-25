/** A new tab is for whoever sets it up first. Everyone else waits until that is done. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Page from "@effect-browser/cdp/Page"
import * as Runtime from "@effect-browser/cdp/Runtime"
import * as Effect from "effect/Effect"
import * as Latch from "effect/Latch"
import { Own } from "../page/turns.ts"
import { here } from "./session.ts"

/** What sets a tab up is known by owning its id. */
export const make = /*#__PURE__*/ Effect.fnUntraced(function*(targetId: string) {
  const { send, tell } = yield* here
  const isSetUp = yield* Latch.make(false)
  // One that goes before that keeps nobody waiting: what comes next says that it is gone.
  yield* Effect.addFinalizer(() => isSetUp.open)
  const letGo = yield* Effect.cached(tell(Runtime.runIfWaitingForDebugger()))
  const either = <A, E, R, E2, R2>(setsUp: Effect.Effect<A, E, R>, others: Effect.Effect<A, E2, R2>) =>
    Effect.flatMap(
      Own,
      (own): Effect.Effect<A, E | E2, R | R2> => own.has(targetId) ? setsUp : Effect.andThen(isSetUp.await, others)
    )
  return {
    /** Lets the tab go for what sets it up, as for one that reads what it shows. */
    running: either(letGo, Effect.void),
    send: <A, R>(command: Effect.Effect<A, Cdp.Failure, R>) => either(send(command), send(command)),
    /** What sets the tab up doesn't wait for Chrome's answer, which may come only once the tab is let go. */
    addInitScript: (source: string) => {
      const adding = Page.addScriptToEvaluateOnNewDocument({ source })
      return either(tell(adding), Effect.asVoid(send(adding)))
    },
    /** The tab is set up. */
    start: isSetUp.open
  }
})
