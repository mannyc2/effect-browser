/**
 * What a program did on a page, as plain data, to do again without that program: record a task that a model or a person's
 * code does once, and replay it from then on. Each act finds its element again by what it was like. Where the page isn't as
 * it was, the walk stops before it does something else.
 */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Url from "effect/http/Url"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import type * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { Locator } from "effect/ui/testing/Locator"
import * as Act from "./Act.ts"
import { Address, withoutSecrets } from "./internal/page/addresses.ts"
import { elementsOf, placeOf } from "./internal/page/approval.ts"
import { unlessClosed } from "./internal/page/closed.ts"
import { couldnt } from "./internal/page/couldnt.ts"
import type { Element, Point } from "./internal/page/outlineTypes.ts"
import { Browser, Id, type Tab } from "./internal/page/pageTypes.ts"
import { quoted } from "./internal/page/text.ts"
import { like, pointOn } from "./internal/page/tree.ts"
import { find, holding, hover, Page, Patience, Ready, url } from "./Page.ts"
import { NotFound, PageError, Refused } from "./PageError.ts"

/** An act, and which tab it was done in. The first one's is the page at hand, and the others opened on the way. */
export const Step = /*#__PURE__*/ Schema.Struct({
  tab: Schema.Int,
  act: Act.Act,
  /** The tabs that opened by it, in that order. */
  opens: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(Schema.Int)),
  /** Where its tab was once all that it led to was over. The last act in a tab has to lead to the same site again. */
  ledTo: /*#__PURE__*/ Schema.optional(Address)
})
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

const idsOf = (pages: ReadonlyArray<Tab>): ReadonlySet<Id> => new Set(Array.map(pages, ({ id }) => id))

/**
 * Runs a program, and gives its walk beside its result: each act that worked. In the end it waits until every tab of the walk
 * is `Page.Ready`, to know where the last acts led.
 */
export const record = /*#__PURE__*/ Effect.fn("effect-browser/Walk/record")(
  function*<A, E, R>(program: Effect.Effect<A, E, R>) {
    const { pages } = yield* Browser
    const before = idsOf(yield* pages)
    const first = yield* Page
    const tabs = [first]
    const numbers = new Map([[first.id, 0]])
    /** A tab that has none yet gets the next one. */
    const numberOf = (page: Tab): number => {
      const number = numbers.get(page.id) ?? tabs.push(page) - 1
      numbers.set(page.id, number)
      return number
    }
    const walk: Array<{ readonly tab: number; readonly act: Act.Act; readonly opens: Array<number> }> = []
    /** What has opened by now did so by the last act in the tab that it opened from. */
    const noted = Effect.map(pages, (pages) => {
      for (const page of pages) {
        const by = Array.findLast(walk, ({ tab }) => tabs[tab]?.id === page.opener)
        if (Option.isSome(by) && !before.has(page.id) && !numbers.has(page.id)) by.value.opens.push(numberOf(page))
      }
    })
    const result = yield* Act.transform(
      program,
      Effect.fnUntraced(function*(perform, act) {
        yield* noted
        const tab = numberOf(yield* Page)
        yield* perform
        walk.push({ tab, act, opens: [] })
      })
    )
    yield* noted
    const end = Effect.option(Effect.andThen(yield* Ready, url))
    const ends = yield* Effect.forEach(tabs, (page) => Effect.provideService(end, Page, page), { concurrency: 4 })
    const steps = Array.map(walk, ({ act, opens, tab }, i): Step => {
      const next = Array.findFirst(Array.drop(walk, i + 1), (step) => step.tab === tab)
      const ledTo = Option.match(next, {
        onNone: () => Option.getOrUndefined(Option.flatten(Array.get(ends, tab))),
        onSome: ({ act }) => act.url
      })
      return { tab, act, ...(Array.isArrayNonEmpty(opens) && { opens }), ...(ledTo !== undefined && { ledTo }) }
    })
    return [result, steps] as const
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
  return Result.all(Array.map(walk, (step): Result.Result<Step, PageError> => {
    const { act } = step
    if (!writes(act)) {
      return act._tag === "Goto" && String.includes(act.to, cut)
        ? Result.fail(refused(Act.format(act), "a secret in this address wasn't kept. Put it back into the act."))
        : Result.succeed(step)
    }
    const { name } = act.element
    const text = Option.getOrElse(Record.get(texts, name), () => act.text)
    return text === cut
      ? Result.fail(refused(Act.format(act), `a secret isn't kept. Give \`replay\` a text for ${quoted(name)}.`))
      : Result.succeed({ ...step, act: { ...act, text } })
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
  const performed = page.perform(yield* requestOf(was, isSame)).pipe(Act.transform((perform, now) => {
    if (isDone(was, now)) return Effect.void
    const isThere = was._tag === "Goto" || siteOf(was.url) === siteOf(now.url)
    // The cursor, or a point, may be on something else.
    const isMeant = Array.every(
      Array.zip(elementsOf(was), elementsOf(now)),
      ([was, now]) => was.role === now.role && isSame(was, now)
    )
    return isThere && isMeant ? perform : Act.refuse(`it was for ${placeOf(was)}, and would be for ${placeOf(now)}.`)
  }))
  yield* was.holding === undefined ? performed : holding(performed, Array.join(was.holding, "+"))
})

/** Fails where an act that is done has led to another site than before, once the page has had time to get there. */
const landed = Effect.fnUntraced(function*({ act, ledTo }: Step) {
  if (ledTo === undefined || siteOf(yield* url) === siteOf(ledTo)) return
  const { outlines, still } = yield* Page
  const patience = Duration.toMillis(yield* Patience)
  // To be still takes a page half a second at least. A made-up page always is, so a test needn't let time pass.
  const tired = Effect.repeat(Effect.ignore(still), { times: Math.ceil(patience / 500) })
  const there = yield* outlines.pipe(
    Stream.filter(({ url }) => siteOf(url) === siteOf(ledTo)),
    Stream.runHead,
    Effect.raceFirst(Effect.as(tired, Option.none())),
    Effect.timeoutOption(patience)
  )
  if (Option.isSome(Option.flatten(there))) return
  const why = `it led to ${withoutSecrets(yield* url)}, and to ${withoutSecrets(ledTo)} when it was recorded.`
  return yield* new PageError({
    tried: `go on after ${Act.format(act)}`,
    reason: new Refused({ why }),
    reachedPage: true
  })
})

/** The tabs of a replay, by their numbers in the walk: the page at hand for the first step, and those that its acts open. */
const makeTabs = Effect.fnUntraced(function*(walk: Walk) {
  const { opened, pages } = yield* Browser
  const tabs = new Map([[walk[0]?.tab ?? 0, yield* Page]])
  const fresh = new Set<Tab>()
  /** Why it isn't known which tab a number is for. */
  const unsure = new Map<number, Refused>()
  const count = yield* SubscriptionRef.make(0)
  yield* opened.pipe(
    Stream.runForEach(() => SubscriptionRef.update(count, Number.increment)),
    Effect.forkScoped({ startImmediately: true })
  )
  return {
    /** The tab for a step, once that is ready. */
    at: Effect.fnUntraced(function*({ act, tab }: Step) {
      const page = tabs.get(tab)
      if (page === undefined) {
        const gone = new NotFound({ target: "the tab that opened then", closest: [] })
        return yield* couldnt(Act.format(act))(unsure.get(tab) ?? gone)
      }
      if (fresh.delete(page)) yield* Effect.provideService(yield* Ready, Page, page)
      return page
    }),
    /** Does a step in the page at hand, and waits for the tabs that it opens. Of more than did, none is sure to be meant. */
    opening: Effect.fnUntraced(function*<E, R>({ opens = [] }: Step, doing: Effect.Effect<void, E, R>) {
      const { id } = yield* Page
      const old = idsOf(yield* pages)
      yield* doing
      if (Array.isReadonlyArrayEmpty(opens)) return
      const come = Effect.map(pages, Array.filter((page) => page.opener === id && !old.has(page.id)))
      yield* SubscriptionRef.changes(count).pipe(
        Stream.mapEffect(() => come),
        Stream.filter(({ length }) => length >= opens.length),
        Stream.runHead,
        Effect.timeoutOption(yield* Patience)
      )
      const all = yield* come
      const why = `${all.length} tabs opened before it, and ${opens.length} when it was recorded.`
      for (const [tab, page] of Array.zip(opens, all)) {
        if (all.length === opens.length) {
          tabs.set(tab, page)
          fresh.add(page)
        } else if (all.length > opens.length) unsure.set(tab, new Refused({ why }))
      }
    })
  }
})

/**
 * Does a walk again, from the page at hand on, and gives the page where it ends. After each act it waits until the page is
 * `Page.Ready`. It stops where the last act in a tab leads to another site than it did, and where more tabs open by an act.
 *
 * `texts` go into fields in place of what was written there, by the name of the field: `{ City: "Oslo" }`. It fails before
 * the first act if a secret is missing, which a walk that was kept in a file goes without.
 */
export const replay = /*#__PURE__*/ Effect.fn("effect-browser/Walk/replay")(
  function*(walk: Walk, texts: Readonly<Record<string, string | Redacted.Redacted>> = {}) {
    let page = yield* Page
    let done = 0
    const stopped = (reason: PageError) => new WalkStopped({ reason, left: Array.drop(walk, done), page: page.id })
    const steps = yield* Effect.mapError(Effect.fromResult(withTexts(walk, texts)), stopped)
    const { at, opening } = yield* makeTabs(walk)
    const go = Effect.fnUntraced(function*(step: Step) {
      page = yield* at(step)
      yield* Effect.provideService(opening(step, again(step.act)), Page, page)
      done++
      // The next act in this tab looks itself where it is.
      const isLast = !Array.some(Array.drop(steps, done), ({ tab }) => tab === step.tab)
      const after = isLast ? Effect.andThen(yield* Ready, landed(step)) : yield* Ready
      yield* Effect.provideService(unlessClosed(after), Page, page)
    })
    yield* Effect.mapError(Effect.forEach(steps, go, { concurrency: 1, discard: true }), stopped)
    return page
  },
  Effect.scoped
)
