/** Targets of a made-up Chrome. */
import { Page, Target, TestCdp } from "@effect-browser/cdp"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

/** Lets every fiber do all that it can do now. */
export const quiet = Effect.repeat(Effect.yieldNow, { times: 100 })

interface Made {
  readonly type?: string
  /** It waits for its first line to run. */
  readonly isHeld?: boolean
  readonly canAccessOpener?: boolean
  /** The session that tells of it. */
  readonly on?: string
}
/** Has Chrome tell of a target. Its session is `on <name>`. */
export const appear = (name: string, { canAccessOpener = false, isHeld = false, on, type = "page" }: Made = {}) =>
  TestCdp.emit(Target.attachedToTarget, {
    sessionId: `on ${name}`,
    waitingForDebugger: isHeld,
    targetInfo: { targetId: name, type, title: "", url: `https://${name}.example`, attached: true, canAccessOpener }
  }, on)
/** What was sent, a line for each: the method, and the session after an "@". */
export const lines = Effect.map(
  TestCdp.sent,
  Array.map(({ method, sessionId }) => sessionId === undefined ? method : `${method} @ ${sessionId}`)
)
/** Attaching as Chrome does it: it tells of the session first, and answers then. */
export const attaching = TestCdp.reply(
  Target.attachToTarget,
  ({ targetId }, on) => Effect.as(appear(targetId, on === undefined ? {} : { on }), { sessionId: `on ${targetId}` })
)
/** By the answer to a command, all is heard that Chrome told before. */
export const heard = Page.bringToFront()
