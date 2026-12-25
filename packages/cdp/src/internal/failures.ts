/** The two ways a command can fail. */
import * as Formatter from "effect/Formatter"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"

/** Chrome refused a command. `code` and `why` are Chrome's own. */
export class CommandRefused extends Schema.TaggedError<CommandRefused, { readonly brand: unique symbol }>(
  "@effect-browser/cdp/Cdp/CommandRefused"
)("CommandRefused", { method: Schema.String, code: Schema.Int, why: Schema.String }) {
  override get message(): string {
    return `Chrome refused ${this.method}: ${this.why}`
  }
}

/**
 * The session is over, so nothing more is sent or heard on it. `because` says why: its target `closed` or `crashed`, it was
 * `detached` by this program or by another one that took it, or the connection was `lost`. `cause` holds what is known besides.
 * `unanswered` names the command that was sent and got no answer any more. Chrome may have done it. A command that fails without
 * that was not done.
 */
export class SessionEnded extends Schema.TaggedError<SessionEnded, { readonly brand: unique symbol }>(
  "@effect-browser/cdp/Cdp/SessionEnded"
)("SessionEnded", {
  because: Schema.Literals(["closed", "crashed", "detached", "lost"]),
  cause: Schema.optional(Schema.Defect()),
  unanswered: Schema.optional(Schema.String)
}) {
  override get message(): string {
    const what = {
      closed: "The target was closed",
      crashed: "The target crashed",
      detached: "The session was detached",
      lost: "There is no connection to Chrome"
    }[this.because]
    return this.cause === undefined ? `${what}.` : `${what}: ${innermost(this.cause)}`
  }
}
/** What the innermost of several errors says. Those around it say only that something went wrong. */
export const innermost = (error: unknown): string => {
  for (const inner of ["reason", "cause", "error", "message"]) {
    const words = Predicate.hasProperty(error, inner) && error[inner] !== undefined ? innermost(error[inner]) : ""
    if (words !== "") return words
  }
  if (Predicate.isObjectKeyword(error)) return ""
  return Predicate.isString(error) ? error : Formatter.format(error)
}

export type Failure = CommandRefused | SessionEnded
export const lost = (cause: unknown): SessionEnded => new SessionEnded({ because: "lost", cause })
