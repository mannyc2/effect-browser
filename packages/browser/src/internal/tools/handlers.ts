/** What the browser's tools do. Calls made together run one after the other, and a failure comes back in words. */
import * as Prompt from "effect/ai/Prompt"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { during } from "../../Change.ts"
import { format } from "../../Outline.ts"
import { Patience } from "../../Page.ts"
import { NotFound, type PageError } from "../../PageError.ts"
import { withoutSecrets } from "../page/addresses.ts"
import { couldnt } from "../page/couldnt.ts"
import type { Box, Point, Ref } from "../page/outlineTypes.ts"
import { Browser, type Id, Page, type Tab } from "../page/pageTypes.ts"
import { next } from "../page/streams.ts"
import { quoted } from "../page/text.ts"
import { pathTo } from "../page/tree.ts"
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

/** The tools on the browser at hand, and the page that follows the model from tab to tab. */
export const make = /*#__PURE__*/ Effect.gen(function*() {
  const browser = yield* Browser
  const tab = yield* SubscriptionRef.make(yield* Page)
  const page = following(tab)
  const calls = yield* Semaphore.make(1)
  const outline = next(page.outlines)
  /** Pixels of the page for each pixel of the picture that the model saw last. */
  let zoom = 1
  const larger = ({ x, y }: Point): Point => ({ x: x * zoom, y: y * zoom })
  const at = (target: Ref | Point) => Predicate.isString(target) ? target : larger(target)
  const numberOf = (id: Id) =>
    Effect.map(
      browser.pages,
      (pages) =>
        Option.match(Array.findFirstIndex(pages, (page) => page.id === id), { onNone: () => 0, onSome: (i) => i + 1 })
    )

  /** Where the tab of the moment has been closed, goes on in the one that opened it, or in the first. */
  const keepOpen = Effect.gen(function*() {
    const open = yield* browser.pages
    const now = yield* SubscriptionRef.get(tab)
    const byId = (id: Id | undefined) => Array.findFirst(open, (page) => page.id === id)
    if (Option.isSome(byId(now.id))) return
    const other = Option.orElse(byId(now.opener), () => Array.head(open))
    yield* SubscriptionRef.set(tab, Option.getOrElse(other, () => now))
  })
  const call = (effect: Effect.Effect<string, PageError | string, Page>) =>
    calls.withPermit(Effect.andThen(keepOpen, effect)).pipe(
      // A model acts on what it has just seen, so what it means is there by now.
      unlessSet(Patience, "3 seconds"),
      Effect.provideService(Page, page),
      Effect.mapError((error) => Predicate.isString(error) ? error : error.message)
    )
  /** An act, and what the page made of it. */
  const act = (doing: Effect.Effect<void, PageError, Page>) =>
    call(Effect.scoped(Effect.gen(function*() {
      const from = yield* SubscriptionRef.get(tab)
      const before = yield* outline
      const opened: Array<Tab> = []
      yield* browser.opened.pipe(
        Stream.filter(({ opener }) => opener === from.id),
        Stream.runForEach((page) => Effect.sync(() => opened.push(page))),
        Effect.forkScoped({ startImmediately: true })
      )
      const changes = yield* during(doing)
      const [other] = opened
      yield* other === undefined ? keepOpen : SubscriptionRef.set(tab, other)
      if (page.id !== from.id) {
        yield* page.settled
        const number = yield* numberOf(page.id)
        const did = other === undefined
          ? `This closed the tab. You are in tab ${number} now.`
          : `This opened tab ${number}, where you are now.`
        return `${did}\n${format(yield* outline)}`
      }
      const brief = Array.map(
        Array.filter(changes, ({ kind }) => kind === "came and went"),
        ({ after = "" }) => `Shown for a moment: ${quoted(after)}`
      )
      const lines = Array.filter([difference(before, yield* outline), ...brief], String.isNonEmpty)
      return Array.join(lines, "\n") || "Nothing changed on the page."
    })))

  const boxOf = Effect.fnUntraced(function*(part: Ref | Box | undefined) {
    if (part === undefined) return undefined
    if (!Predicate.isString(part)) {
      return { ...larger(part), width: part.width * zoom, height: part.height * zoom }
    }
    const { root } = yield* outline
    return yield* Option.match(pathTo(root, part), {
      onNone: () => couldnt("take a picture")(new NotFound({ target: part, closest: [] })),
      onSome: ([node]) => Effect.succeed(node.box)
    })
  })

  const handlers = toolkit.of({
    look: () => call(Effect.map(outline, (outline) => format(outline))),
    screenshot: ({ part }, { modelOutput }) =>
      call(Effect.gen(function*() {
        const box = yield* boxOf(part)
        const whole = yield* page.screenshot(box, 1)
        const scale = Math.min(1, (yield* ScreenshotSize) / Math.max(whole.box.width, whole.box.height))
        const { data, mediaType } = scale < 1 ? yield* page.screenshot(box, scale) : whole
        if (part === undefined) zoom = 1 / scale
        yield* modelOutput([Prompt.filePart({ mediaType, data })])
        return part === undefined ? "The tab as it is now." : "That part of the tab."
      })),
    find: ({ text }) =>
      call(Effect.map(outline, (outline) => {
        const wanted = String.toLowerCase(text)
        const lines = Array.filter(
          Array.drop(linesOf(outline), 1),
          (line) => String.includes(String.toLowerCase(line), wanted)
        )
        return Array.join(Array.take(lines, 50), "\n") || `Nothing on the page says ${quoted(text)}.`
      })),
    wait: ({ seconds, until }) =>
      call(Effect.gen(function*() {
        const before = yield* outline
        const quiet = until === "still" ? page.still : Effect.andThen(next(page.changes), page.settled)
        const ended = yield* Effect.timeoutOption(quiet, seconds * 1000)
        const changed = difference(before, yield* outline)
        if (Option.isSome(ended)) return changed || "It is still, and nothing changed in words."
        return String.trimEnd(`Not ${until} after ${seconds} seconds.\n${changed}`)
      })),
    tabs: () =>
      call(Effect.gen(function*() {
        const lines = yield* Effect.forEach(yield* browser.pages, ({ id, outlines }, i) =>
          Effect.map(next(outlines), ({ title, url }) =>
            `${i + 1}. ${title || "Untitled"} (${withoutSecrets(url)})${id === page.id ? ", where you are" : ""}`), {
          concurrency: 4
        })
        return Array.join(lines, "\n")
      })),
    goto: ({ url }) =>
      isWeb(url)
        ? act(Effect.andThen(page.perform({ _tag: "Goto", to: url }), page.settled))
        : Effect.fail(`${quoted(url)} is no web address. Begin it with https://.`),
    back: () => act(Effect.andThen(page.perform({ _tag: "Back" }), page.settled)),
    switch_tab: (params) =>
      call(Effect.gen(function*() {
        const number = globalThis.Number(String.replace(params.tab, /\D/g, ""))
        const other = Array.get(yield* browser.pages, number - 1)
        if (Option.isNone(other)) return yield* Effect.fail(`There is no tab ${params.tab}.`)
        yield* SubscriptionRef.set(tab, other.value)
        return format(yield* outline)
      })),
    click: ({ on }) => act(page.perform({ _tag: "Click", on: at(on), button: "left", count: 1 })),
    hover: ({ on }) => act(page.perform({ _tag: "Hover", on: at(on) })),
    drag: ({ from, to }) => act(page.perform({ _tag: "Drag", on: at(from), to: at(to) })),
    fill: ({ field, text }) => act(page.perform({ _tag: "Fill", on: at(field), text })),
    type: ({ text }) => act(page.perform({ _tag: "Type", text })),
    press: ({ keys }) => act(page.perform({ _tag: "Press", keys })),
    select: ({ field, option }) => act(page.perform({ _tag: "Select", on: at(field), options: [option] })),
    scroll: ({ by, over }) =>
      act(page.perform({ _tag: "Scroll", by: { x: 0, y: by }, over: over === undefined ? over : at(over) }))
  })
  return { handlers, page }
})
