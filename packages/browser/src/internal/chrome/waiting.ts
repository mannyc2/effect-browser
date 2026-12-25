/**
 * A new tab waits to be let go. Until then, what it is told comes before its first script. If its opener can't reach it, as
 * with most links, it has no process yet and answers nothing, so then nothing may wait for an answer.
 */
import type { Protocol } from "devtools-protocol"
import * as Effect from "effect/Effect"
import * as Latch from "effect/Latch"
import type { Commands } from "../page/pageTypes.ts"
import { trusted } from "../page/trusted.ts"
import { Own } from "../page/turns.ts"
import type { Failure, Session } from "./cdp.ts"

/** Commands that set something up, which Chrome answers with nothing. */
export const answersNothing =
  /^(Emulation|Network|Page)\.(set(?!VirtualTimePolicy|Cookie$)|enable|clear|emulate(?!NetworkConditionsByRule))/

export interface Waiting {
  /** Lets the tab go for what sets it up, and has everyone else wait until it is set up. */
  readonly running: Effect.Effect<void>
  readonly send: Session["send"]
  readonly addInitScript: (source: string) => Effect.Effect<void, Failure>
  /** The tab is set up. */
  readonly start: Effect.Effect<void>
}

/** `isHeld` says whether Chrome has the tab wait. What sets it up is known by owning its id. */
export const make = (session: Session, info: Protocol.Target.TargetInfo, isHeld: boolean): Waiting => {
  const isSetUp = Latch.makeUnsafe(false)
  let waits = isHeld
  const letGo = Effect.suspend(() => {
    if (!waits) return Effect.void
    waits = false
    return session.tell("Runtime.runIfWaitingForDebugger")
  })
  const setsUp = Effect.map(Own, (own) => own.has(info.targetId))
  const running = Effect.flatMap(setsUp, (setsUp) => setsUp ? letGo : isSetUp.await)
  const isBefore = Effect.map(setsUp, (setsUp) => waits && setsUp)
  return {
    running,
    send: (method, ...params) =>
      Effect.flatMap(isBefore, (isBefore) => {
        if (isBefore && answersNothing.test(method)) {
          return Effect.as(session.tell(method, ...params), trusted<Commands[typeof method]["returnType"]>({}))
        }
        const sent = session.send(method, ...params)
        return isBefore && info.canAccessOpener ? sent : Effect.andThen(running, sent)
      }),
    addInitScript: (source) =>
      Effect.flatMap(isBefore, (isBefore) =>
        isBefore
          ? session.tell("Page.addScriptToEvaluateOnNewDocument", { source })
          : Effect.andThen(running, Effect.asVoid(session.send("Page.addScriptToEvaluateOnNewDocument", { source })))),
    start: Effect.andThen(letGo, isSetUp.open)
  }
}
