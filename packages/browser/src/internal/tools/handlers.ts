/** What the browser's tools do. Calls made together run one after the other, and a failure comes back in words. */
import * as Prompt from "effect/ai/Prompt"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { during } from "../../Change.ts"
import { format } from "../../Outline.ts"
import { Patience } from "../../Page.ts"
import type { PageError } from "../../PageError.ts"
import { withoutSecrets } from "../page/addresses.ts"
import { isGone } from "../page/closed.ts"
import type { Point, Ref } from "../page/outlineTypes.ts"
import { Browser, type Id, Page, type PageEvent, type Tab } from "../page/pageTypes.ts"
import { next } from "../page/streams.ts"
import { cut, limited, quoted } from "../page/text.ts"
import { unlessSet } from "../page/unlessSet.ts"
import { difference, linesOf } from "./difference.ts"
import { following } from "./following.ts"
import { toolkit } from "./toolkit.ts"

/** The most pixels that a model's screenshot has along its longer side. */
export const ScreenshotSize = /*#__PURE__*/ Context.Reference<number>("effect-browser/BrowserTools/ScreenshotSize", {
  defaultValue: () => 1280
})

/** Where a model may go by itself. Other addresses open files of this computer, or pages of Chrome's own. */
const isWeb = (url: string) => /^(https?:|data:|about:blank$)/i.test(url)

const elsewhere = "It may be busy: wait for it, or go elsewhere."

/** A box that the page put up, and what was done about it. */
const boxed = ({ answer, kind, message }: Extract<PageEvent, { readonly _tag: "DialogAnswered" }>): string => {
  if (kind === "alert") return `A box said ${quoted(message)}.`
  const asked = kind === "beforeunload" ? "whether to leave the page" : quoted(message)
  if (answer === "false") return `A box asked ${asked}, and the answer was Cancel.`
  // What a program writes there may be a secret.
  return `A box asked ${asked}, and ${kind === "prompt" ? "it was answered" : "the answer was OK"}.`
}

/** A line, or what is around the words found in it: one line may be a whole file, as of JSON. */
const around = (line: string, at: number): string =>
  line.length <= 1000 ? line : cut(at < 500 ? line : `…${String.slice(line, at - 500)}`, 1000)

/** Hears of each for as long as the scope is open. */
const hearing = <A, E>(all: Stream.Stream<A, E>, hear: (one: A) => void) =>
  all.pipe(
    Stream.runForEach((one) => Effect.sync(() => hear(one))),
    Effect.ignore,
    Effect.forkScoped({ startImmediately: true })
  )

/** Runs calls one after the other. Where one fails, the acts that a model asked for before it heard of that aren't done. */
const oneByOne = /*#__PURE__*/ Effect.gen(function*() {
  const calls = yield* Semaphore.make(1)
  let asked = 0
  let unaware = 0
  const failed = Effect.gen(function*() {
    // The model may be in the middle of its next call. It hears of this one once that is here, too.
    yield* Effect.sleep(Math.min(Duration.toMillis(yield* Patience), 1000))
    unaware = asked
  })
  return <A, E, R>(effect: Effect.Effect<A, E, R>, isAct: boolean) =>
    Effect.suspend(() => {
      const nth = ++asked
      const done = Effect.suspend((): Effect.Effect<A, E | string, R> =>
        isAct && nth <= unaware ? Effect.fail("This wasn't done, as a call before it failed.") : effect
      )
      return calls.withPermit(Effect.tapError(done, () => failed))
    })
})

/** The tools on the browser at hand, and the page that follows the model from tab to tab. */
export const make = /*#__PURE__*/ Effect.gen(function*() {
  const browser = yield* Browser
  const scope = yield* Effect.scope
  const tab = yield* SubscriptionRef.make(yield* Page)
  const page = following(tab)
  const inTurn = yield* oneByOne
  /** Fails after a while, as a script of the page may never end. */
  const answered = <A>(effect: Effect.Effect<A, PageError>) =>
    Effect.timeoutOrElse(effect, {
      duration: "10 seconds",
      orElse: () => Effect.fail(`The page doesn't answer. ${elsewhere}`)
    })
  const outline = answered(next(page.outlines))
  /** Ends once the page runs a script of ours. */
  const answers = Effect.ignore(page.send("Runtime.evaluate", { expression: "0" }))
  /** Pixels of the page for each pixel of the picture that the model saw last. */
  let zoom = 1
  const larger = ({ x, y }: Point): Point => ({ x: x * zoom, y: y * zoom })
  const at = (target: Ref | Point) => Predicate.isString(target) ? target : larger(target)
  /** A tab keeps its number, so that it never means another one. */
  const numbers = new Map<Id, number>()
  const numbered = Effect.map(browser.pages, (pages) =>
    Array.map(pages, (page) => {
      const number = numbers.get(page.id) ?? numbers.size + 1
      numbers.set(page.id, number)
      return { page, number }
    }))

  /** Where the tab of the moment has gone, goes on in the one that opened it, in the first, or in a new one. */
  const keepOpen = Effect.gen(function*() {
    const open = yield* browser.pages
    const now = yield* SubscriptionRef.get(tab)
    const byId = (id: Id | undefined) => Array.findFirst(open, (page) => page.id === id)
    if (Option.isSome(byId(now.id))) return
    const other = Option.orElse(byId(now.opener), () => Array.head(open))
    const another = Scope.provide(browser.newPage, scope)
    yield* SubscriptionRef.set(tab, yield* Option.match(other, { onNone: () => another, onSome: Effect.succeed }))
  })
  const call = (effect: Effect.Effect<string, PageError | string, Page>, isAct = false) =>
    inTurn(Effect.andThen(keepOpen, effect), isAct).pipe(
      // A model acts on what it has just seen, so what it means is there by now.
      unlessSet(Patience, "3 seconds"),
      Effect.provideService(Page, page),
      Effect.mapError((error) => Predicate.isString(error) ? error : error.message)
    )
  const acting = (effect: Effect.Effect<string, PageError | string, Page>) => call(effect, true)
  /** An act, and what the page made of it. A page that hangs can still be left. */
  const act = (doing: Effect.Effect<void, PageError, Page>, { isLeaving = false } = {}) =>
    acting(Effect.scoped(Effect.gen(function*() {
      const from = yield* SubscriptionRef.get(tab)
      const before = isLeaving
        ? yield* Effect.option(Effect.timeout(outline, "2 seconds"))
        : Option.some(yield* outline)
      const opened: Array<Tab> = []
      yield* hearing(browser.opened, (page) => {
        if (page.opener === from.id) opened.push(page)
      })
      const boxes: Array<string> = []
      yield* hearing(page.events, (event) => {
        if (event._tag === "DialogAnswered") boxes.push(boxed(event))
      })
      let asks = false
      yield* hearing(page.on("Page.javascriptDialogOpening"), () => {
        asks = true
      })
      yield* hearing(page.on("Page.javascriptDialogClosed"), () => {
        asks = false
      })
      const done = yield* Deferred.make<void>()
      /** Where the act led, and what shows there. A window that it opened may close itself by then. */
      const arrived = Effect.gen(function*() {
        const open = yield* browser.pages
        const other = Array.findFirst(opened, ({ id }) => Array.some(open, (page) => page.id === id))
        yield* Option.match(other, { onNone: () => keepOpen, onSome: (other) => SubscriptionRef.set(tab, other) })
        if (page.id !== from.id || opened.length > 0) yield* page.settled
        return { after: yield* outline, other }
      }).pipe(Effect.retry({ times: 10, while: (error) => !Predicate.isString(error) && isGone(error) }))
      const became = Effect.gen(function*() {
        const all = Effect.tap(doing, Deferred.succeed(done, undefined))
        const changes = Option.isSome(before) ? yield* during(all) : yield* Effect.as(all, [])
        const { after, other } = yield* arrived
        if (page.id !== from.id) {
          const number = Array.findFirst(yield* numbered, (tab) => tab.page.id === page.id).pipe(
            Option.match({ onNone: () => "another tab", onSome: ({ number }) => `tab ${number}` })
          )
          const did = Option.isNone(other)
            ? `This closed the tab. You are in ${number} now.`
            : `This opened ${number}, where you are now.`
          return [did, format(after)]
        }
        const brief = Array.map(
          Array.filter(changes, ({ kind }) => kind === "came and went"),
          ({ after = "" }) => `Shown for a moment: ${quoted(cut(after, 200))}`
        )
        return [
          Option.match(before, { onNone: () => format(after), onSome: (before) => difference(before, after) }),
          ...brief,
          opened.length > 0 ? "This opened a tab that has closed itself." : ""
        ]
      })
      /** Ends once a script of the page lets nothing else run, however slow the page may be until then. */
      const hangs = answers.pipe(
        Effect.timeoutOption("10 seconds"),
        Effect.delay("5 seconds"),
        // While a box is open the page says nothing, and a person may be asked what to answer.
        Effect.repeat({ until: (answered) => Option.isNone(answered) && !asks })
      )
      const stuck = Effect.gen(function*() {
        yield* hangs
        // An act on such a page takes a while to be given up.
        if (Option.isNone(yield* Effect.timeoutOption(Deferred.await(done), "15 seconds"))) {
          return yield* Effect.fail(`The page doesn't answer, so this may not have been done. ${elsewhere}`)
        }
        // A page on its way elsewhere says nothing either, until the next one is there.
        if (Option.isSome(yield* Effect.timeoutOption(answers, "3 seconds"))) yield* hangs
        return [`This was done, but the page doesn't answer since. ${elsewhere}`]
      })
      const lines = yield* Effect.raceFirst(became, stuck)
      return Array.join(Array.filter([...boxes, ...lines], String.isNonEmpty), "\n") || "Nothing changed on the page."
    })))

  const handlers = toolkit.of({
    look: ({ from = 0 }) =>
      call(Effect.map(outline, (outline) => {
        const whole = format(outline, { maxLength: Infinity })
        return limited(String.slice(whole, from), 20_000) || "That was all."
      })),
    screenshot: ({ part }, { modelOutput }) =>
      call(Effect.gen(function*() {
        const shown = part === undefined || Predicate.isString(part)
          ? part
          : { ...larger(part), width: part.width * zoom, height: part.height * zoom }
        const whole = yield* answered(page.screenshot(shown, 1))
        const scale = Math.min(1, (yield* ScreenshotSize) / Math.max(whole.box.width, whole.box.height))
        const { data, mediaType } = scale < 1 ? yield* answered(page.screenshot(shown, scale)) : whole
        if (part === undefined) zoom = 1 / scale
        yield* modelOutput([Prompt.filePart({ mediaType, data })])
        return part === undefined ? "The tab as it is now." : "That part of the tab."
      })),
    find: ({ text }) =>
      call(Effect.map(outline, (outline) => {
        const wanted = String.toLowerCase(text)
        const found = Array.flatMap(Array.drop(linesOf(outline), 1), (line) =>
          Option.match(String.indexOf(String.toLowerCase(line), wanted), {
            onNone: () => [],
            onSome: (at) => [around(line, at)]
          }))
        return limited(Array.join(found, "\n"), 8000) || `Nothing on the page says ${quoted(text)}.`
      })),
    wait: ({ seconds, until }) =>
      call(Effect.gen(function*() {
        const before = yield* outline
        // Those of `page` would wait for the next tab.
        const { changes } = yield* SubscriptionRef.get(tab)
        const quiet = until === "still" ? page.still : Effect.andThen(next(changes), page.settled)
        const ended = yield* Effect.timeoutOption(quiet, seconds * 1000)
        const changed = difference(before, yield* outline)
        if (Option.isSome(ended)) return changed || "It is still, and nothing changed in words."
        return String.trimEnd(`Not ${until} after ${seconds} seconds.\n${changed}`)
      })),
    tabs: () =>
      call(Effect.gen(function*() {
        const lines = yield* Effect.forEach(yield* numbered, ({ number, page: { id, outlines } }) => {
          const here = id === page.id ? ", where you are" : ""
          return next(outlines).pipe(
            Effect.map(({ title, url }) => `${number}. ${title || "Untitled"} (${withoutSecrets(url)})${here}`),
            Effect.timeout("3 seconds"),
            Effect.orElseSucceed(() => `${number}. A tab that doesn't answer${here}`)
          )
        }, { concurrency: 4 })
        return Array.join(lines, "\n")
      })),
    goto: ({ url }) =>
      isWeb(url)
        ? act(Effect.andThen(page.perform({ _tag: "Goto", to: url }), page.settled), { isLeaving: true })
        : Effect.fail(`${quoted(url)} is no web address. Begin it with https://.`),
    back: () => act(Effect.andThen(page.perform({ _tag: "Back" }), page.settled), { isLeaving: true }),
    switch_tab: (params) =>
      acting(Effect.gen(function*() {
        const number = globalThis.Number(String.replace(params.tab, /\D/g, ""))
        const other = Array.findFirst(yield* numbered, (tab) => tab.number === number)
        if (Option.isNone(other)) return yield* Effect.fail(`There is no tab ${params.tab}.`)
        yield* SubscriptionRef.set(tab, other.value.page)
        return format(yield* outline)
      })),
    click: ({ on }) => act(page.perform({ _tag: "Click", on: at(on), button: "left", count: 1 })),
    hover: ({ on }) => act(page.perform({ _tag: "Hover", on: at(on) })),
    drag: ({ from, to }) => act(page.perform({ _tag: "Drag", on: at(from), to: at(to) })),
    fill: ({ field, text }) => act(page.perform({ _tag: "Fill", on: at(field), text })),
    type: ({ text }) => act(page.perform({ _tag: "Type", text })),
    press: ({ keys }) => act(page.perform({ _tag: "Press", keys })),
    select: ({ field, options }) => act(page.perform({ _tag: "Select", on: at(field), options })),
    scroll: ({ by, over }) =>
      act(page.perform({ _tag: "Scroll", by: { x: 0, y: by }, over: over === undefined ? over : at(over) }))
  })
  return { handlers, page }
})
