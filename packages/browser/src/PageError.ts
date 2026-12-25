/**
 * The one error everything on a page fails with. `reason` says why, and `isRetryable` whether to try again. Catch one
 * reason with `Effect.catchReason("PageError", "NotFound", …)`.
 */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Schema from "effect/Schema"
import { why } from "./internal/page/causes.ts"

/** Nothing on the page matched in time. `closest` holds the nearest matches, in words. */
export class NotFound
  extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>("effect-browser/PageError/NotFound")(
    "NotFound",
    { target: Schema.String, closest: Schema.Array(Schema.String) }
  )
{
  override get message(): string {
    const nearest = Array.isReadonlyArrayNonEmpty(this.closest)
      ? ` The nearest: ${Array.join(this.closest, ", ")}.`
      : ""
    return `nothing matches ${this.target}.${nearest}`
  }
}

/** Several elements matched, so it isn't clear which one is meant. `matches` holds them, in words. */
export class Ambiguous
  extends Schema.TaggedError<Ambiguous, { readonly brand: unique symbol }>("effect-browser/PageError/Ambiguous")(
    "Ambiguous",
    { target: Schema.String, matches: Schema.Array(Schema.String) }
  )
{
  override get message(): string {
    return `several elements match ${this.target}: ${Array.join(this.matches, ", ")}.`
  }
}

/**
 * The element is on the page but can't take the input. `because` says why: it is `moving` where the page moved or replaced it
 * each time that the input was on its way. `by` names what covers it, or what it has become since a guard judged it. It was
 * `replaced` where the page did so once it had some of the input: between a press and its release, or while a text was
 * written. Then the page has noticed that, but not a click, or not all of the text. A box is `unchanged` that a click
 * didn't tick or clear.
 */
export class NotUsable
  extends Schema.TaggedError<NotUsable, { readonly brand: unique symbol }>("effect-browser/PageError/NotUsable")(
    "NotUsable",
    {
      target: Schema.String,
      because: Schema.Literals([
        "hidden",
        "disabled",
        "covered",
        "moving",
        "changed",
        "unchanged",
        "replaced",
        "wrong kind"
      ]),
      by: Schema.optional(Schema.String)
    }
  )
{
  override get message(): string {
    if (this.because === "wrong kind") return `${this.target} is another kind of element.`
    if (this.because === "unchanged") return `${this.target} is as it was, though it was pressed.`
    if (this.because === "changed") return `${this.target} changed after a guard judged it, to ${this.by}.`
    if (this.because === "replaced") {
      return `the page put another in place of ${this.target} meanwhile, so this may have done nothing.`
    }
    return `${this.target} is ${this.because}${this.by === undefined ? "" : ` by ${this.by}`}.`
  }
}

/** A guard refused the act before it happened. */
export class Refused
  extends Schema.TaggedError<Refused, { readonly brand: unique symbol }>("effect-browser/PageError/Refused")(
    "Refused",
    { why: Schema.String }
  )
{
  override get message(): string {
    return this.why
  }
}

/** The address couldn't be loaded, as on a DNS failure. An HTTP error page does load. `url` goes without its secrets. */
export class NotLoaded
  extends Schema.TaggedError<NotLoaded, { readonly brand: unique symbol }>("effect-browser/PageError/NotLoaded")(
    "NotLoaded",
    { url: Schema.String, why: Schema.String }
  )
{
  override get message(): string {
    return `${this.url} didn't load: ${this.why}.`
  }
}

/** The function given to `Page.evaluate` threw in the page. */
export class ScriptThrew
  extends Schema.TaggedError<ScriptThrew, { readonly brand: unique symbol }>("effect-browser/PageError/ScriptThrew")(
    "ScriptThrew",
    { message: Schema.String }
  )
{}

/** The tab was closed, or it crashed. */
export class PageGone
  extends Schema.TaggedError<PageGone, { readonly brand: unique symbol }>("effect-browser/PageError/PageGone")(
    "PageGone",
    { because: Schema.Literals(["closed", "crashed"]) }
  )
{
  override get message(): string {
    return `the tab ${this.because === "closed" ? "was closed" : "crashed"}.`
  }
}

/** Chrome refused a command. */
export class CommandFailed extends Schema.TaggedError<CommandFailed, { readonly brand: unique symbol }>(
  "effect-browser/PageError/CommandFailed"
)("CommandFailed", { method: Schema.String, message: Schema.String }) {}

/** The browser is gone, with every page in it, or it couldn't be reached. `cause` is what its connection ended with. */
export class BrowserLost
  extends Schema.TaggedError<BrowserLost, { readonly brand: unique symbol }>("effect-browser/PageError/BrowserLost")(
    "BrowserLost",
    { cause: Schema.Defect() }
  )
{
  override get message(): string {
    return `the browser is gone, or can't be reached (${why(Cause.fail(this.cause))}).`
  }
}

/** Why something on a page failed. */
export const Reason = /*#__PURE__*/ Schema.Union([
  NotFound,
  Ambiguous,
  NotUsable,
  Refused,
  NotLoaded,
  ScriptThrew,
  PageGone,
  CommandFailed,
  BrowserLost
])
export type Reason = typeof Reason.Type

/** Something on a page failed. `message` is a sentence: what was tried, and why it failed. */
export class PageError
  extends Schema.TaggedError<PageError, { readonly brand: unique symbol }>("effect-browser/PageError/PageError")(
    "PageError",
    {
      tried: Schema.String,
      reason: Reason,
      /** False only when the page can't have noticed the try, so doing it again can't do it twice. */
      reachedPage: Schema.Boolean
    }
  )
{
  /**
   * Whether trying again is safe, and may work: the page hasn't noticed the first try, and the reason may pass. It
   * speaks of the act that failed, not of those before it, which a retry around them all does again.
   */
  get isRetryable(): boolean {
    return !this.reachedPage && Array.contains(["NotFound", "NotUsable", "NotLoaded"], this.reason._tag)
  }

  override get message(): string {
    return `Couldn't ${this.tried}: ${this.reason.message}`
  }
}
