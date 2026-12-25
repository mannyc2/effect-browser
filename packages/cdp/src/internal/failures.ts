/** The two ways a command can fail. */
import * as Cause from "effect/Cause"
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
 */
export class SessionEnded extends Schema.TaggedError<SessionEnded, { readonly brand: unique symbol }>(
  "@effect-browser/cdp/Cdp/SessionEnded"
)("SessionEnded", {
  because: Schema.Literals(["closed", "crashed", "detached", "lost"]),
  cause: Schema.optional(Schema.Defect())
}) {
  override get message(): string {
    const more = this.cause === undefined ? "" : ` (${Cause.prettyErrors(Cause.fail(this.cause))[0]?.message})`
    return {
      closed: `The target was closed${more}.`,
      crashed: `The target crashed${more}.`,
      detached: `The session was detached${more}.`,
      lost: `The connection to Chrome was lost${more}.`
    }[this.because]
  }
}

export type Failure = CommandRefused | SessionEnded
export const lost = (cause: unknown): SessionEnded => new SessionEnded({ because: "lost", cause })
