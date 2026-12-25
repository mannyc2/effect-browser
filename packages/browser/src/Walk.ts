/**
 * What a program did on a page, as plain data, to do again without that program: record a task that a model or a person's
 * code does once, and replay it from then on. Each act finds its element again by what it was like. Where the page isn't as
 * it was, the walk stops before it does something else, and where it can't tell whether an act was done, it asks.
 */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Url from "effect/http/Url"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Redacted from "effect/Redacted"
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
import { ending } from "./internal/page/ending.ts"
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
  ledTo: /*#__PURE__*/ Schema.optional(Address),
  /**
   * A replay stopped in this act, and can't know whether it was done all the same, as an order that was sent before the tab
   * crashed. `replay` doesn't begin with such a step in the walk: take this off to do it again, or leave the step out.
   */
  mayBeDone: /*#__PURE__*/ Schema.optional(Schema.Boolean)
})
export type Step = typeof Step.Type
/**
 * Steps, in the order they were done. `Schema.fromJsonString(Walk.Walk)` keeps them in a file, without their secrets. Leave
 * some out or change them as in any array.
 */
export const Walk = /*#__PURE__*/ Schema.Array(Step)
export type Walk = typeof Walk.Type

/** A walk couldn't go on. Where the act that failed may have been done all the same, the first step that is `left` says so. */
export class WalkStopped
  extends Schema.TaggedError<WalkStopped, { readonly brand: unique symbol }>("effect-browser/Walk/WalkStopped")(
    "WalkStopped",
    {
      reason: PageError,
      /** What isn't known to be done, from the act that failed on, with the texts of this time. */
      left: Walk,
      /** The tab it stopped in, to go on in with `Page.layerId`. */
      page: Id
    }
  )
{
  override get message(): string {
    const isUnsure = this.reason.reachedPage && this.left[0]?.mayBeDone === true
    return `The walk stopped with ${this.left.length} to go. ${this.reason.message}${
      isUnsure ? " It may have been done all the same." : ""
    }`
  }
}

/**
 * Whether an element of the same kind is the one that an act was recorded for. Unless changed with `Effect.provideService`,
 * it has the same name and the same surroundings: "Remove" in the row of Ada is never "Remove" in another's. Where these are
 * cut, `whole` tells whether the rest is the same, too.
 */
export const Likeness = /*#__PURE__*/ Context.Reference<(was: Element, now: Element) => boolean>(
  "effect-browser/Walk/Likeness",
  { defaultValue: () => (was, now) => was.name === now.name && was.within === now.within && was.whole === now.whole }
)

const idsOf = (pages: ReadonlyArray<Tab>): ReadonlySet<Id> => new Set(Array.map(pages, ({ id }) => id))

/**
 * Runs a program, and gives its walk beside its result: each act that worked. In the end it waits until every tab is
 * `Page.Ready`, to know where the last acts led.
 */
export const record = /*#__PURE__*/ Effect.fn("effect-browser/Walk/record")(
  function*<A, E, R>(program: Effect.Effect<A, E, R>) {
    const { pages } = yield* Browser
    const before = idsOf(yield* pages)
    const tabs = [yield* Page]
    const walk: Array<{ readonly tab: number; readonly act: Act.Act; readonly opens: Array<number> }> = []
    const numberOf = (page: Tab) => tabs.findIndex(({ id }) => id === page.id)
    /** What has opened since did so by the last act in the tab that it opened from. */
    const noted = Effect.map(pages, (pages) => {
      for (const page of pages) {
        const by = Array.findLast(walk, ({ tab }) => tabs[tab]?.id === page.opener)
        if (Option.isSome(by) && !before.has(page.id) && numberOf(page) < 0) by.value.opens.push(tabs.push(page) - 1)
      }
    })
    const result = yield* Act.transform(
      program,
      Effect.fnUntraced(function*(perform, act) {
        yield* noted
        const page = yield* Page
        if (numberOf(page) < 0) tabs.push(page)
        yield* perform
        walk.push({ tab: numberOf(page), act, opens: [] })
      })
    )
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

const siteOf = (url: string) =>
  Result.match(Url.fromString(url), { onFailure: () => url, onSuccess: ({ origin }) => origin })
const cut = "<redacted>"
const refused = (tried: string, why: string) => couldnt(tried)(new Refused({ why }))

/** What a replay that stopped knew. */
interface Known {
  /** The fields that the whole walk writes in. */
  readonly names: ReadonlyArray<string>
  readonly tabs: ReadonlyMap<number, Tab>
  /** The tabs that were open before it all began. */
  readonly before: ReadonlySet<Id>
}
/** By the acts that such a replay left, which are no other walk's, so that the next one can go on with them. */
const knownOf = /*#__PURE__*/ new WeakMap<Act.Act, Known>()

const writes = /*#__PURE__*/ Act.Act.isAnyOf(["Fill", "Type"])
type Writing = Extract<Act.Act, { readonly _tag: "Fill" | "Type" }>
const writingIn = (walk: Walk) => Array.filter(Array.map(walk, ({ act }) => act), writes)
/** Whether one text can't stand for all these: not for the pieces of one in a field, nor for other ones in other fields. */
const areSeveral = ([first, ...others]: ReadonlyArray<Writing>) =>
  first !== undefined && Array.some(others, (act) => {
    const isSameField = siteOf(act.url) === siteOf(first.url) && act.element.role === first.element.role &&
      act.element.within === first.element.within && act.element.whole === first.element.whole
    return isSameField ? act._tag === "Type" : act.text === cut || !Equal.equals(act.text, first.text)
  })
/** The act with this time's text, unless it isn't one to begin with. */
const actOf = (
  { act, mayBeDone }: Step,
  texts: Readonly<Record<string, string | Redacted.Redacted>>
): Result.Result<Act.Act, PageError> => {
  const no = (why: string) => Result.fail(refused(Act.format(act), why))
  if (mayBeDone === true) {
    return no("a walk stopped in it, so it may be done already. Take `mayBeDone` off the step, or leave the step out.")
  }
  if (act._tag === "Goto" && String.includes(act.to, cut)) {
    return no("a secret in this address wasn't kept. Put it back into the act.")
  }
  if (act._tag === "Press" && act.keys === cut) return no("a secret isn't kept. Put the key back into the act.")
  if (!writes(act)) return Result.succeed(act)
  const { isSecret, name } = act.element
  const text = Option.getOrElse(Record.get(texts, name), () => act.text)
  if (text === cut) return no(`a secret isn't kept. Give \`replay\` a text for ${quoted(name)}.`)
  // What is left of the walk has it too, and may go into a file.
  return Result.succeed({ ...act, text: isSecret === true && Predicate.isString(text) ? Redacted.make(text) : text })
}
/** The walk with other texts in its fields, unless one of them can't be placed, or a secret of its own is missing. */
const withTexts = (
  walk: Walk,
  names: ReadonlyArray<string>,
  texts: Readonly<Record<string, string | Redacted.Redacted>>
): Result.Result<Walk, PageError> => {
  const given = Record.keys(texts)
  const unknown = Array.findFirst(given, (name) => !Array.contains(names, name))
  if (Option.isSome(unknown)) {
    const all = Array.join(Array.map(names, quoted), ", ") || "no field"
    return Result.fail(refused(`write in ${quoted(unknown.value)}`, `the walk writes in ${all}.`))
  }
  const unclear = Array.findFirst(given, (name) =>
    areSeveral(Array.filter(writingIn(walk), ({ element }) => element.name === name)))
  if (Option.isSome(unclear)) {
    const why = "the walk writes several texts under this name. Put the new ones into its acts instead."
    return Result.fail(refused(`write in ${quoted(unclear.value)}`, why))
  }
  return Result.all(Array.map(walk, (step) => Result.map(actOf(step, texts), (act): Step => ({ ...step, act }))))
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
/** A click on a box only turns it, and it may be so already. */
const isDone = (was: Act.Act, now: Act.Act) =>
  was._tag === "Click" && now._tag === "Click" && was.element.isTicked !== undefined &&
  now.element.isTicked === (/radio/.test(was.element.role) || !was.element.isTicked)

/** Waits until the page is at a site, for as long as input waits for its target, and says whether it got there. */
const arrives = Effect.fnUntraced(function*(to: string) {
  const { outlines, still } = yield* Page
  const patience = Duration.toMillis(yield* Patience)
  // To be still takes a page half a second at least. A made-up page always is, so a test needn't let time pass.
  const tired = Effect.repeat(Effect.ignore(still), { times: Math.ceil(patience / 500) })
  const there = yield* outlines.pipe(
    Stream.filter(({ url }) => siteOf(url) === siteOf(to)),
    Stream.runHead,
    Effect.raceFirst(Effect.as(tired, Option.none())),
    Effect.timeoutOption(patience)
  )
  return Option.isSome(Option.flatten(there))
})

const again = Effect.fnUntraced(function*(was: Act.Act) {
  const page = yield* Page
  const isLike = yield* Likeness
  // A secret never goes into a field that isn't for one.
  const isSame = (was: Element, now: Element) => isLike(was, now) && (was.isSecret !== true || now.isSecret === true)
  let isElsewhere = false
  const once = Effect.flatMap(requestOf(was, isSame), (request) =>
    Act.transform(page.perform(request), (perform, now) => {
      isElsewhere = was._tag !== "Goto" && siteOf(was.url) !== siteOf(now.url)
      if (!isElsewhere && isDone(was, now)) return Effect.void
      // The cursor, or a point, may be on something else.
      const isMeant = Array.every(
        Array.zip(elementsOf(was), elementsOf(now)),
        ([was, now]) => was.role === now.role && isSame(was, now)
      )
      return !isElsewhere && isMeant
        ? perform
        : Act.refuse(`it was for ${placeOf(was)}, and would be for ${placeOf(now)}.`)
    }))
  // The page before may have the same button as the one that is still on its way.
  const performed = once.pipe(Effect.catchIf(() => isElsewhere, (error) =>
    Effect.flatMap(arrives(was.url), (isThere) => isThere ? once : Effect.fail(error))))
  yield* was.holding === undefined ? performed : holding(performed, Array.join(was.holding, "+"))
})
/** Fails where an act that is done has led to another site than before. */
const landed = Effect.fnUntraced(function*({ act, ledTo }: Step) {
  if (ledTo === undefined || siteOf(yield* url) === siteOf(ledTo) || (yield* arrives(ledTo))) return
  const why = `it led to ${withoutSecrets(yield* url)}, and to ${withoutSecrets(ledTo)} when it was recorded.`
  return yield* new PageError({ tried: `go on after ${Act.format(act)}`, reason: new Refused({ why }), reachedPage: true })
})

/** The tabs of a replay, by their numbers in the walk: the page at hand for the first step, and those that its acts open. */
const makeTabs = Effect.fnUntraced(function*(walk: Walk) {
  const { opened, pages } = yield* Browser
  const [first] = walk
  const known = first && knownOf.get(first.act)
  const before = known?.before ?? idsOf(yield* pages)
  const tabs = new Map<number, Tab>([...(known?.tabs ?? []), [first?.tab ?? 0, yield* Page]])
  const fresh = new Set<Tab>()
  const tooMany = new Map<number, Refused>()
  const count = yield* SubscriptionRef.make(0)
  yield* opened.pipe(
    Stream.runForEach(() => SubscriptionRef.update(count, Number.increment)),
    Effect.forkScoped({ startImmediately: true })
  )
  return {
    before,
    tabs,
    /** The tab for a step, once that is ready. */
    at: Effect.fnUntraced(function*({ act, tab }: Step) {
      const page = tabs.get(tab)
      if (page === undefined) {
        const gone = new NotFound({ target: "the tab that opened then", closest: [] })
        return yield* couldnt(Act.format(act))(tooMany.get(tab) ?? gone)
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
      const come = Effect.map(pages, (pages) =>
        Array.filter(pages, (page) => page.opener === id && !old.has(page.id)))
      yield* SubscriptionRef.changes(count).pipe(
        Stream.mapEffect(() => come),
        Stream.filter(({ length }) => length >= opens.length),
        Stream.runHead,
        Effect.timeoutOption(yield* Patience)
      )
      const all = yield* come
      const why = `${all.length} tabs opened before it, and ${opens.length} when it was recorded.`
      for (const [tab, page] of Array.zip(opens, all)) {
        if (all.length > opens.length) tooMany.set(tab, new Refused({ why }))
        if (all.length !== opens.length) continue
        tabs.set(tab, page)
        fresh.add(page)
      }
    }),
    /** Closes the tabs that opened on the way, but the one where the walk ends. */
    end: Effect.fnUntraced(function*(last: Tab) {
      const own = idsOf(Array.fromIterable(tabs.values()))
      const left = Array.filter(
        yield* pages,
        ({ id, opener }) => id !== last.id && !before.has(id) && opener !== undefined && own.has(opener)
      )
      yield* Effect.forEach(left, ({ close }) => ending(close), { concurrency: 4, discard: true })
    })
  }
})

/**
 * Does a walk again, from the page at hand on, and gives the page where it ends. After each act it waits until the page is
 * `Page.Ready`. The other tabs that opened on the way are closed in the end, but not where it stops.
 *
 * `texts` go into fields in place of what was written there, by the name of the field: `{ City: "Oslo" }`. One name is for one
 * text: where the walk writes several under it, as in two addresses, change its acts instead. It fails before the first act if
 * a secret is missing, which a walk that was kept in a file goes without.
 */
export const replay = /*#__PURE__*/ Effect.fn("effect-browser/Walk/replay")(
  function*(walk: Walk, texts: Readonly<Record<string, string | Redacted.Redacted>> = {}) {
    let page = yield* Page
    let left = walk
    const { at, before, end, opening, tabs } = yield* makeTabs(walk)
    const names = Array.dedupe([
      ...Array.map(writingIn(walk), ({ element }) => element.name),
      ...Array.flatMap(walk, ({ act }) => knownOf.get(act)?.names ?? [])
    ])
    const stopped = (reason: PageError) => {
      const own = Array.map(left, (step): Step => ({ ...step, act: { ...step.act } }))
      const error = new WalkStopped({ reason, left: own, page: page.id })
      for (const { act } of error.left) knownOf.set(act, { names, tabs, before })
      return error
    }
    left = yield* Effect.mapError(Effect.fromResult(withTexts(walk, names, texts)), stopped)
    const go = Effect.fnUntraced(function*(step: Step) {
      page = yield* at(step)
      const rest = Array.drop(left, 1)
      const doing = Effect.tapError(again(step.act), ({ reachedPage }) =>
        Effect.sync(() => {
          if (reachedPage) left = [{ ...step, mayBeDone: true }, ...rest]
        }))
      yield* Effect.provideService(opening(step, doing), Page, page)
      left = rest
      // The next act in this tab looks itself where it is.
      const isLast = !Array.some(rest, ({ tab }) => tab === step.tab)
      const after = isLast ? Effect.andThen(yield* Ready, landed(step)) : yield* Ready
      yield* Effect.provideService(unlessClosed(after), Page, page)
    })
    yield* Effect.mapError(Effect.forEach(left, go, { concurrency: 1, discard: true }), stopped)
    yield* end(page)
    return page
  },
  Effect.scoped
)
