/** A stretch of a page's life, for a model: what changed, and a screenshot of how it ended. */
import * as Prompt from "effect/ai/Prompt"
import * as Array from "effect/Array"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { format, net } from "./Change.ts"
import { Address, withoutSecrets } from "./internal/page/addresses.ts"
import { Change } from "./internal/page/changeTypes.ts"
import { Page, Screenshot } from "./internal/page/pageTypes.ts"
import { next } from "./internal/page/streams.ts"
import type { PageError } from "./PageError.ts"

/** What happened on a page in one stretch of time. */
export class Moment extends Schema.Class<Moment, { readonly brand: unique symbol }>("effect-browser/Moment/Moment")({
  url: Address,
  title: Schema.String,
  /** The net changes, oldest first. Empty where the page only drew, as a canvas or a video does. */
  changes: Schema.Array(Change),
  /** Taken at the end, so it shows every change. */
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
 * stretch goes on, so nothing is missed. A stretch in which nothing changed, in words or in the picture, gives none.
 */
export const every = (length: Duration.Input): Stream.Stream<Moment, PageError, Page> =>
  Stream.unwrap(Effect.gen(function*() {
    const page = yield* Page
    const gathered = yield* Queue.unbounded<Change, PageError>()
    yield* page.changes.pipe(
      Stream.runForEach((change) => Queue.offer(gathered, change)),
      Effect.catchCause((cause) => Queue.failCause(gathered, cause)),
      Effect.forkScoped
    )
    let last: Uint8Array | undefined
    return Stream.fromEffectSchedule(Effect.void, Schedule.fixed(length)).pipe(
      Stream.drop(1),
      Stream.mapEffect(() => Effect.flatMap(Queue.clear(gathered), make)),
      Stream.filter(({ changes, screenshot: { data } }) => {
        const drew = last !== undefined && !Equal.equals(last, data)
        last = data
        return Array.isReadonlyArrayNonEmpty(changes) || drew
      }),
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
