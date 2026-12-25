/** An act may close its own tab, as the last one of a sign-in does. That is no failure of the act. */
import * as Effect from "effect/Effect"
import type { PageError, Reason } from "../../PageError.ts"

export const isClosed = (reason: Reason): boolean => reason._tag === "PageGone" && reason.because === "closed"
/** The tab was closed, or it crashed. */
export const isGone = ({ reason }: PageError): boolean => reason._tag === "PageGone"
/** Does what comes after an act, unless that has closed the tab. */
export const unlessClosed = <A, R>(after: Effect.Effect<A, PageError, R>): Effect.Effect<void, PageError, R> =>
  after.pipe(Effect.asVoid, Effect.catchIf(({ reason }) => isClosed(reason), () => Effect.void))
