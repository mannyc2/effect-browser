/**
 * What a program did on a page, as plain data, to do again without that program: record a task that a model or a person's
 * code does once, and replay it from then on. Each act finds its element again by what it was like. Where the page isn't as
 * it was, the walk stops before it does something else.
 */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import type * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import type { Locator } from "effect/ui/testing/Locator"
import * as Act from "./Act.ts"
import { elementsOf, placeOf } from "./internal/page/approval.ts"
import { unlessClosed } from "./internal/page/closed.ts"
import { couldnt } from "./internal/page/couldnt.ts"
import type { Element, Point } from "./internal/page/outlineTypes.ts"
import { Browser, Id, type Tab } from "./internal/page/pageTypes.ts"
import { quoted } from "./internal/page/text.ts"
import { like, pointOn } from "./internal/page/tree.ts"
import { find, holding, hover, Page, Patience, Ready } from "./Page.ts"
import { NotFound, PageError, Refused } from "./PageError.ts"

/** An act, and which tab it was done in. The first one's is the page at hand, and the others opened on the way. */
export const Step = /*#__PURE__*/ Schema.Struct({ tab: Schema.Int, act: Act.Act })
export type Step = typeof Step.Type
/**
 * Steps, in the order they were done. `Schema.fromJsonString(Walk.Walk)` keeps them in a file, without their secrets. Leave
 * some out or change them as in any array.
 */
export const Walk = /*#__PURE__*/ Schema.Array(Step)
export type Walk = typeof Walk.Type

/** An act couldn't be done again. Where `reason.reachedPage` is true, it may have done something all the same. */
export class WalkStopped
  extends Schema.TaggedError<WalkStopped, { readonly brand: unique symbol }>("effect-browser/Walk/WalkStopped")(
    "WalkStopped",
    {
      reason: PageError,
      /** What isn't done yet, from the act that failed on. */
      left: Walk,
      /** The tab it stopped in, to go on in with `Page.layerId`. */
      page: Id
    }
  )
{
  override get message(): string {
    return `The walk stopped with ${this.left.length} to go. ${this.reason.message}`
  }
}

/**
 * Whether an element of the same kind is the one that an act was recorded for. Unless changed with `Effect.provideService`,
 * it has the same name and the same surroundings: "Remove" in the row of Ada is never "Remove" in another's.
 */
export const Likeness = /*#__PURE__*/ Context.Reference<(was: Element, now: Element) => boolean>(
  "effect-browser/Walk/Likeness",
  { defaultValue: () => (was, now) => was.name === now.name && was.within === now.within }
)

/** Runs a program, and gives its walk beside its result: each act that worked. */
export const record = /*#__PURE__*/ Effect.fn("effect-browser/Walk/record")(
  function*<A, E, R>(program: Effect.Effect<A, E, R>) {
    const { id } = yield* Page
    const tabs = [id]
    const walk: Array<Step> = []
    const result = yield* Act.transform(
      program,
      Effect.fnUntraced(function*(perform, act) {
        yield* perform
        const { id } = yield* Page
        if (!Array.contains(tabs, id)) tabs.push(id)
        walk.push({ tab: tabs.indexOf(id), act })
      })
    )
    return [result, walk] as const
  }
)

const writes = /*#__PURE__*/ Act.Act.isAnyOf(["Fill", "Type"])
const cut = "<redacted>"
const refused = (tried: string, why: string) => couldnt(tried)(new Refused({ why }))
/** The walk with other texts in its fields, unless one of them isn't in it, or a secret of its own is missing. */
const withTexts = (
  walk: Walk,
  texts: Readonly<Record<string, string | Redacted.Redacted>>
): Result.Result<Walk, PageError> => {
  const acts = Array.map(walk, ({ act }) => act)
  const names = Array.dedupe(Array.map(Array.filter(acts, writes), ({ element }) => element.name))
  const unknown = Array.findFirst(Record.keys(texts), (name) => !Array.contains(names, name))
  if (Option.isSome(unknown)) {
    const all = Array.join(Array.map(names, quoted), ", ") || "no field"
    return Result.fail(refused(`write in ${quoted(unknown.value)}`, `the walk writes in ${all}.`))
  }
  return Result.all(Array.map(walk, ({ act, tab }): Result.Result<Step, PageError> => {
    if (!writes(act)) {
      return act._tag === "Goto" && String.includes(act.to, cut)
        ? Result.fail(refused(Act.format(act), "a secret in this address wasn't kept. Put it back into the act."))
        : Result.succeed({ act, tab })
    }
    const { name } = act.element
    const text = Option.getOrElse(Record.get(texts, name), () => act.text)
    return text === cut
      ? Result.fail(refused(Act.format(act), `a secret isn't kept. Give \`replay\` a text for ${quoted(name)}.`))
      : Result.succeed({ act: { ...act, text }, tab })
  }))
}

/** Where an act was for a point of its element, the same point of it now. */
const targetOf = Effect.fnUntraced(function*(alike: Locator, at: Point | undefined) {
  if (at === undefined) return alike
  yield* hover(alike) // brings it into view
  const [node] = yield* find(alike)
  return node === undefined ? alike : pointOn(node, at)
})
/** Asks for an act anew, on what its elements are now. */
const requestOf = Effect.fnUntraced(function*(act: Act.Act, isSame: (was: Element, now: Element) => boolean) {
  const now = (element: Element) => targetOf(like(element, isSame), element.at)
  if (act._tag === "Scroll") return { ...act, over: act.over && (yield* now(act.over)) }
  if (act._tag === "Drag") return { ...act, on: yield* now(act.element), to: yield* now(act.to) }
  return "element" in act ? { ...act, on: yield* now(act.element) } : act
})
const siteOf = (url: string) =>
  Result.match(Url.fromString(url), { onFailure: () => url, onSuccess: ({ origin }) => origin })
/** A click on a box only turns it, and it may be so already. */
const isDone = (was: Act.Act, now: Act.Act) =>
  was._tag === "Click" && now._tag === "Click" && was.element.isTicked !== undefined &&
  now.element.isTicked === (/radio/.test(was.element.role) || !was.element.isTicked)

const again = Effect.fnUntraced(function*(was: Act.Act) {
  const page = yield* Page
  const isLike = yield* Likeness
  // A secret never goes into a field that isn't for one.
  const isSame = (was: Element, now: Element) => isLike(was, now) && (was.isSecret !== true || now.isSecret === true)
  const performed = page.perform(yield* requestOf(was, isSame)).pipe(
    Act.transform((perform, now) => isDone(was, now) ? Effect.void : perform),
    Act.guard((now) => {
      const isThere = was._tag === "Goto" || siteOf(was.url) === siteOf(now.url)
      // The cursor, or a point, may be on something else.
      const isMeant = Array.every(
        Array.zip(elementsOf(was), elementsOf(now)),
        ([was, now]) => was.role === now.role && isSame(was, now)
      )
      return isThere && isMeant
        ? Effect.void
        : Act.refuse(`it was for ${placeOf(was)}, and would be for ${placeOf(now)}.`)
    })
  )
  yield* was.holding === undefined ? performed : holding(performed, Array.join(was.holding, "+"))
})

/** The tab for each step: the page at hand for the first, then the next that opened from a page, once that is ready. */
const makeTabs = Effect.fnUntraced(function*(walk: Walk) {
  const browser = yield* Browser
  const known = new Map([[walk[0]?.tab, yield* Page]])
  const opened = yield* Queue.unbounded<Tab>()
  yield* browser.opened.pipe(
    Stream.filter(({ opener }) => opener !== undefined),
    Stream.runForEach((page) => Queue.offer(opened, page)),
    Effect.forkScoped({ startImmediately: true })
  )
  return Effect.fnUntraced(function*({ act, tab }: Step) {
    const page = known.get(tab) ?? (yield* Queue.take(opened).pipe(Effect.timeoutOrElse({
      duration: yield* Patience,
      orElse: () => couldnt(Act.format(act))(new NotFound({ target: "the tab that opened then", closest: [] }))
    })))
    if (!known.has(tab)) yield* Effect.provideService(yield* Ready, Page, page)
    known.set(tab, page)
    return page
  })
})

/**
 * Does a walk again, from the page at hand on, and gives the page where it ends. After each act it waits until the page is
 * `Page.Ready`. `texts` go into fields in place of what was written there, by the name of the field: `{ City: "Oslo" }`. It
 * fails before the first act if a secret is missing, which a walk that was kept in a file goes without.
 */
export const replay = /*#__PURE__*/ Effect.fn("effect-browser/Walk/replay")(
  function*(walk: Walk, texts: Readonly<Record<string, string | Redacted.Redacted>> = {}) {
    let page = yield* Page
    let done = 0
    const stopped = (reason: PageError) => new WalkStopped({ reason, left: Array.drop(walk, done), page: page.id })
    const steps = yield* Effect.mapError(Effect.fromResult(withTexts(walk, texts)), stopped)
    const tabFor = yield* makeTabs(walk)
    const go = Effect.fnUntraced(function*(step: Step) {
      page = yield* tabFor(step)
      yield* Effect.provideService(again(step.act), Page, page)
      done++
      yield* Effect.provideService(unlessClosed(yield* Ready), Page, page)
    })
    yield* Effect.mapError(Effect.forEach(steps, go, { concurrency: 1, discard: true }), stopped)
    return page
  },
  Effect.scoped
)
