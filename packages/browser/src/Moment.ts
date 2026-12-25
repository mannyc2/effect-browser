/** A stretch of a page's life, for a model: what changed, and a screenshot of how it ended. */
import * as Prompt from "effect/ai/Prompt"
import * as Array from "effect/Array"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { format, net } from "./Change.ts"
import { Address, withoutSecrets } from "./internal/page/addresses.ts"
import { Change } from "./internal/page/changeTypes.ts"
import { Page, Screenshot } from "./internal/page/pageTypes.ts"
import { next } from "./internal/page/streams.ts"
import type { CommandFailed, PageError, PageGone } from "./PageError.ts"

/** What happened on a page in one stretch of time. */
export class Moment extends Schema.Class<Moment, { readonly brand: unique symbol }>("effect-browser/Moment/Moment")({
  url: Address,
  title: Schema.String,
  /** The net changes of the whole page, oldest first. Empty where it only drew, as a canvas or a video does. */
  changes: Schema.Array(Change),
  /** Taken at the end. It shows the window, so nothing that changed out of view. */
  screenshot: Screenshot
}) {}

/** The moment these changes make: their net, and a screenshot taken now. For a rhythm of your own, group `Page.changes`. */
export const make = /*#__PURE__*/ Effect.fn("effect-browser/Moment/make")(function*(changes: Iterable<Change>) {
  const page = yield* Page
  const { title, url } = yield* next(page.outlines)
  return new Moment({ url, title, changes: net(changes), screenshot: yield* page.screenshot(undefined, 1) })
})

/**
 * What happened in each stretch of this length, one after the other, until it is interrupted. While the reader is busy the
 * stretch goes on, so nothing is missed. A stretch in which nothing changed, in words or in the picture, gives none. If
 * Chrome has no picture, it logs so, and the next moment tells of that stretch too.
 */
export const every = (length: Duration.Input): Stream.Stream<Moment, PageError, Page> =>
  Stream.unwrap(Effect.gen(function*() {
    const page = yield* Page
    const gathered = yield* Queue.unbounded<Change, PageError>()
    yield* page.changes.pipe(
      Stream.runForEach((change) => Queue.offer(gathered, change)),
      Effect.catchCause((cause) => Queue.failCause(gathered, cause)),
      Effect.forkScoped({ startImmediately: true })
    )
    const untold: Array<Change> = []
    let last: Uint8Array | undefined
    /** A page that has gone ends the changes too, unless it follows a model, which goes on in another tab. */
    const isMissing = ({ message }: CommandFailed | PageGone) =>
      Effect.as(Effect.logWarning(`A moment has no picture yet: ${message}`), undefined)
    /** None where there is nothing to tell. */
    const moment = Effect.gen(function*() {
      untold.push(...yield* Queue.clear(gathered))
      const moment = yield* make(untold).pipe(
        Effect.catchReasons("PageError", { CommandFailed: isMissing, PageGone: isMissing })
      )
      if (moment === undefined) return undefined
      untold.length = 0
      const { data } = moment.screenshot
      const drew = last !== undefined && !Equal.equals(last, data)
      last = data
      return Array.isReadonlyArrayNonEmpty(moment.changes) || drew ? moment : undefined
    })
    return Stream.fromEffectSchedule(Effect.void, Schedule.fixed(length)).pipe(
      Stream.drop(1),
      Stream.mapEffect(() => moment),
      Stream.filter(Predicate.isNotUndefined),
      Stream.provideService(Page, page)
    )
  }))

/** The moment as one user message: the changes in words, then the picture. Say what to do with it in a system message. */
export const toPrompt = ({ changes, screenshot: { data, mediaType }, title, url }: Moment): Prompt.Prompt => {
  const words = Array.isReadonlyArrayNonEmpty(changes)
    ? format(changes)
    : "Nothing changed in words, only in the picture."
  return Prompt.make([{
    role: "user",
    content: [{ type: "text", text: `${title} (${withoutSecrets(url)})\n${words}` }, { type: "file", mediaType, data }]
  }])
}
