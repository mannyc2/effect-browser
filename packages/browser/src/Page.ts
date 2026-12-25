/**
 * The page at hand. Every function here works on the page in its context: a provider's layer gives the browser's first one,
 * and `Page.layer`, `Page.layerOpenedBy` and `Page.layerId` give others.
 *
 * Acts on a page happen one at a time, in the order asked, each together with its guards. A read waits for the acts asked
 * before it, and not for other reads. Screenshots, changes and events don't wait: they show the page as it is now.
 * Everything fails with `PageError`.
 *
 * So one page is no place for several visits at once: each would read what the last of them shows. Give each a tab of
 * its own, with `Effect.provide(Page.layer)`.
 */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import type { Locator } from "effect/ui/testing/Locator"
import * as Locators from "effect/ui/testing/Locator"
import type { Request, Target } from "./internal/page/actTypes.ts"
import { withoutSecrets } from "./internal/page/addresses.ts"
import type { Change } from "./internal/page/changeTypes.ts"
import { couldnt } from "./internal/page/couldnt.ts"
import { ending } from "./internal/page/ending.ts"
import { firstOf, isLocator, matches, one } from "./internal/page/find.ts"
import { chord, hold } from "./internal/page/keys.ts"
import type { Box, Node, Outline } from "./internal/page/outlineTypes.ts"
import {
  Browser,
  type Events,
  type Follow,
  type Id,
  Page,
  type PageEvent,
  type Screenshot,
  type Send,
  type Tab
} from "./internal/page/pageTypes.ts"
import { call } from "./internal/page/source.ts"
import { next } from "./internal/page/streams.ts"
import { tidy } from "./internal/page/text.ts"
import { closest, describe, isBlank } from "./internal/page/tree.ts"
import { Held } from "./internal/page/turns.ts"
import { text as textIn } from "./Outline.ts"
import { NotFound, NotUsable, PageError, PageGone } from "./PageError.ts"

export { Id, Page, Screenshot } from "./internal/page/pageTypes.ts"
export type { Tab } from "./internal/page/pageTypes.ts"

const onPage = <A, E, R>(f: (page: Tab) => Effect.Effect<A, E, R>) => Effect.flatMap(Page, f)
const following = <A, E>(f: (page: Tab) => Stream.Stream<A, E>) => Stream.unwrap(Effect.map(Page, f))
const perform = (act: Request) => onPage((page) => page.perform(act))

// Waiting

/** How long input waits for its target. 10 seconds, unless changed with `Effect.provideService`. With 0 it tries once. */
export const Patience = /*#__PURE__*/ Context.Reference<Duration.Input>("effect-browser/Page/Patience", {
  defaultValue: () => "10 seconds"
})
/**
 * Waits until the page has loaded, and then until nothing new has shown for half a second: 5 seconds at most, or one and a
 * half where text only changes in place, as a clock or a price does. It doesn't look at what the page marks as busy, but
 * `Page.waitForGone(Locator.attr("aria-busy", "true"))` does.
 */
export const settled: Effect.Effect<void, PageError, Page> = /*#__PURE__*/ onPage((page) => page.settled)
/**
 * Waits until the picture hasn't changed for half a second, as for a game on a canvas. A page with a clock or a video is
 * never still, so bound it with `Effect.timeout`.
 */
export const still: Effect.Effect<void, PageError, Page> = /*#__PURE__*/ onPage((page) => page.still)
/** What `goto`, `back` and `reload` wait for once the new page has begun. `settled`, unless changed. */
export const Ready = /*#__PURE__*/ Context.Reference<Effect.Effect<void, PageError, Page>>(
  "effect-browser/Page/Ready",
  {
    defaultValue: () => settled
  }
)
const ready = /*#__PURE__*/ Effect.flatten(Ready)

/** Waits for one element, as input does. One that is gone never comes again, so only a locator is waited for. */
const located = Effect.fnUntraced(function*(target: Target, tried: string) {
  const page = yield* Page
  const patience = isLocator(target) ? Duration.toMillis(yield* Patience) : 0
  const [, node] = yield* one(page, target, patience).pipe(
    Effect.mapError((reason) => reason._tag === "PageError" ? reason : couldnt(`${tried} it`)(reason))
  )
  return node
})
const waitUntil = Effect.fnUntraced(
  function*<A>(locator: Locator, what: string, pick: (found: ReadonlyArray<Node>, outline: Outline) => A | undefined) {
    const page = yield* Page
    let latest = Option.none<Outline>()
    const words = Effect.suspend(() => {
      const near = Option.match(latest, {
        onNone: () => [],
        onSome: (outline) => closest(outline, locator.description)
      })
      const where = Option.match(latest, {
        onNone: () => "a page that hasn't shown yet",
        onSome: ({ url }) => withoutSecrets(url)
      })
      const nearest = Array.isReadonlyArrayNonEmpty(near) ? ` Nearest: ${Array.join(near, ", ")}.` : ""
      return Effect.logWarning(`Still waiting for ${what}, on ${where}.${nearest}`)
    })
    // It says so once, and goes on waiting.
    yield* Effect.forkScoped(Effect.delay(words, yield* Patience))
    return yield* page.outlines.pipe(
      Stream.map((outline) => {
        latest = Option.some(outline)
        return pick(locator.all(outline.root), outline)
      }),
      Stream.filter(Predicate.isNotUndefined),
      next
    )
  },
  Effect.scoped
)

// Going places

/**
 * Loads an address, and waits until it is ready. It fails with `NotLoaded` where the site can't be reached or a rule blocks
 * it. An error page that the site answers with does load. Where it is given up before the new page begins, as by
 * `Effect.timeout`, the tab stays on the page it shows.
 */
export const goto = /*#__PURE__*/ Effect.fn("effect-browser/Page/goto")((url: string) =>
  Effect.andThen(perform({ _tag: "Goto", to: url }), ready)
)
/** Goes back to the previous page, and waits until it is ready. */
export const back: Effect.Effect<void, PageError, Page> = /*#__PURE__*/ Effect.withSpan(
  /*#__PURE__*/ Effect.andThen(/*#__PURE__*/ perform({ _tag: "Back" }), ready),
  "effect-browser/Page/back"
)
/** Loads the page again, and waits until it is ready. */
export const reload: Effect.Effect<void, PageError, Page> = /*#__PURE__*/ Effect.withSpan(
  /*#__PURE__*/ Effect.andThen(/*#__PURE__*/ perform({ _tag: "Reload" }), ready),
  "effect-browser/Page/reload"
)
/** Closes the tab. */
export const close: Effect.Effect<void, PageError, Page> = /*#__PURE__*/ onPage((page) => page.close)
/** Gives the page this many CSS pixels to show itself in. */
export const resize = /*#__PURE__*/ Effect.fn("effect-browser/Page/resize")(
  function*({ height, width }: { readonly width: number; readonly height: number }) {
    yield* send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 0, mobile: false })
  }
)

// Input. Each waits up to `Patience` for its target to be there and able to take it, and scrolls it into view. A locator
// has to mean one element: if several match, nothing is done and the error lists them. What leads to another page ends
// once all of that has come. What the page then fills in itself, `waitFor` and `settled` wait for.

/**
 * Clicks. `count: 2` double-clicks. Where that leads to another page, this ends once that has begun: `Page.settled` waits until
 * it is all there.
 */
export const click = /*#__PURE__*/ Effect.fn("effect-browser/Page/click")((
  on: Target,
  { button = "left", count = 1 }: {
    readonly button?: "left" | "right" | "middle" | undefined
    readonly count?: number | undefined
  } = {}
) => perform({ _tag: "Click", on, button, count }))
/** Moves the pointer over the target. */
export const hover = /*#__PURE__*/ Effect.fn("effect-browser/Page/hover")((on: Target) =>
  perform({ _tag: "Hover", on })
)
/** Drags from one place to another. */
export const drag = /*#__PURE__*/ Effect.fn("effect-browser/Page/drag")((from: Target, to: Target) =>
  perform({ _tag: "Drag", on: from, to })
)
/** Types the text into a field in place of what it holds. */
export const fill = /*#__PURE__*/ Effect.fn("effect-browser/Page/fill")(
  (field: Target, text: string | Redacted.Redacted) => perform({ _tag: "Fill", on: field, text })
)
/** Types the text where the cursor is, so click a field first. */
export const type = /*#__PURE__*/ Effect.fn("effect-browser/Page/type")((text: string | Redacted.Redacted) =>
  perform({ _tag: "Type", text })
)
/**
 * Presses a key or a chord, such as `"Enter"`, `"ArrowLeft"` or `"Control+A"`, where the cursor is, so click or fill that first.
 * Where you repeat it, and a press leads to another page, the next one is for that page.
 */
export const press = /*#__PURE__*/ Effect.fn("effect-browser/Page/press")((keys: string) =>
  perform({ _tag: "Press", keys })
)
/** Keeps a key or a chord down while the effect runs: `Page.click(row).pipe(Page.holding("Shift"))`. */
export const holding: {
  (keys: string): <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | PageError, R | Page>
  <A, E, R>(effect: Effect.Effect<A, E, R>, keys: string): Effect.Effect<A, E | PageError, R | Page>
} = /*#__PURE__*/ dual(
  2,
  /*#__PURE__*/ Effect.fn("effect-browser/Page/holding")(
    function*<A, E, R>(effect: Effect.Effect<A, E, R>, keys: string) {
      const held = yield* Held
      const all = yield* Effect.mapError(chord(keys), couldnt(`hold ${keys}`))
      return yield* Effect.provideService(effect, Held, [...held, ...all]).pipe(
        hold((event) => send("Input.dispatchKeyEvent", event), all, held)
      )
    }
  )
)
/** Scrolls by CSS pixels: the page, or what scrolls under `over`. */
export const scroll = /*#__PURE__*/ Effect.fn("effect-browser/Page/scroll")((
  { over, x = 0, y = 0 }: {
    readonly x?: number | undefined
    readonly y?: number | undefined
    readonly over?: Target | undefined
  }
) => perform({ _tag: "Scroll", by: { x, y }, over }))
/** Chooses options of a list by their labels. */
export const select = /*#__PURE__*/ Effect.fn("effect-browser/Page/select")(
  (field: Target, ...options: ReadonlyArray<string>) => perform({ _tag: "Select", on: field, options })
)
/**
 * Ticks a checkbox, a radio button or a switch, or clears it with `false`, which no radio button can be. Does nothing
 * where it is so already. Fails where a click leaves it as it was for as long as `Patience`, as where the page asks
 * first whether you are sure: then `click` it, and answer that.
 */
export const check = /*#__PURE__*/ Effect.fn("effect-browser/Page/check")(function*(field: Target, on = true) {
  const page = yield* Page
  const node = yield* located(field, "find")
  const now = node.props.checked
  if (now === on) return
  const tried = on ? "tick it" : "clear it"
  const unfit = (because: "wrong kind" | "unchanged") => new NotUsable({ target: describe(node), because })
  if (now === undefined || node.role === "radio" && !on) return yield* couldnt(tried)(unfit("wrong kind"))
  yield* click(field)
  // One that is gone by now did its part, as a task does that leaves the list once it is done.
  const isTurned = (outline: Outline) => !Array.some(matches(field, outline), ({ props }) => props.checked === !on)
  const turned = yield* firstOf(page.outlines, isTurned, Duration.toMillis(yield* Patience))
  if (Option.isNone(turned)) return yield* new PageError({ tried, reason: unfit("unchanged"), reachedPage: true })
})

// Reading

/**
 * What the whole page shows now, as a tree whose controls carry refs. `Outline.format` puts it in words for a model. A
 * password reads `••••`, and so does what was typed as a `Redacted`. Of an iframe from another site only the place is known.
 */
export const outline: Effect.Effect<Outline, PageError, Page> = /*#__PURE__*/ onPage((page) => next(page.outlines))
/** The text the page shows, a line for each block. */
export const text: Effect.Effect<string, PageError, Page> = /*#__PURE__*/ Effect.map(outline, textIn)
/** The text one element shows, or what a field holds, all on one line. Waits for it as input does. */
export const textOf = /*#__PURE__*/ Effect.fn("effect-browser/Page/textOf")(function*(target: Target) {
  const node = yield* located(target, "read")
  return tidy(HtmlLocator.value(node) ?? Locators.textOf(node))
})
/** Every element that matches now. None is an empty array, not a failure. */
export const find = /*#__PURE__*/ Effect.fn("effect-browser/Page/find")((locator: Locator) =>
  Effect.map(outline, ({ root }) => locator.all(root))
)
/**
 * Waits until an element matches and shows, for as long as it takes, and returns it. Bound it with `Effect.timeout`. After
 * `Patience` it logs once what it is waiting for, and what on the page comes nearest.
 */
export const waitFor = /*#__PURE__*/ Effect.fn("effect-browser/Page/waitFor")((locator: Locator) =>
  waitUntil(locator, locator.description, ([node]) => node)
)
/** Waits until no element matches, as for a "Loading…" to go. */
export const waitForGone = /*#__PURE__*/ Effect.fn("effect-browser/Page/waitForGone")(function*(locator: Locator) {
  const isGone = (found: ReadonlyArray<Node>, outline: Outline) => found.length === 0 ? outline : undefined
  // Between two pages nothing shows for a moment. The next one may show it again, as one that loads itself anew does.
  while (isBlank(yield* waitUntil(locator, `${locator.description} to go`, isGone))) {
    yield* settled
    if (isBlank(yield* outline)) return
  }
})
/**
 * Runs a function in the page, and checks what it returns with a schema. The function is sent as source, so it sees only
 * its own arguments and the page's globals. A bundler that makes names short but keeps those of functions has to bundle this
 * library too.
 */
export const evaluate = /*#__PURE__*/ Effect.fn("effect-browser/Page/evaluate")(
  function*<S extends Schema.Constraint, Args extends ReadonlyArray<Schema.Json>>(
    result: S,
    run: (...args: Args) => unknown,
    ...args: Args
  ): Effect.fn.Return<S["Type"], PageError | Schema.SchemaError, Page | S["DecodingServices"]> {
    const page = yield* Page
    return yield* Schema.decodeUnknownEffect(result)(yield* page.evaluate(call(run, ...args)))
  }
)
/** The page's address. */
export const url: Effect.Effect<string, PageError, Page> = /*#__PURE__*/ Effect.catchTag(
  /*#__PURE__*/ evaluate(Schema.String, () => location.href),
  "SchemaError",
  Effect.die
)
/** The page's title. */
export const title: Effect.Effect<string, PageError, Page> = /*#__PURE__*/ Effect.catchTag(
  /*#__PURE__*/ evaluate(Schema.String, () => document.title),
  "SchemaError",
  Effect.die
)
/**
 * What a read gives now, and again each time that changes: `Page.follow(Page.textOf(price))`. It reads again when what
 * the page shows changes, and a slow reader skips to the newest. What doesn't show, such as a variable of the page's
 * own script, may change unnoticed: for that use `Effect.repeat`, with `until` and a `schedule`. It never ends by itself:
 * `Stream.filter` and `Stream.runHead` take what you wait for.
 */
export const follow = <A, E, R>(read: Effect.Effect<A, E, R>): Stream.Stream<A, E | PageError, R | Page> =>
  following((page) => page.outlines).pipe(Stream.mapEffect(() => read), Stream.changes)

// Seeing

/** A picture of the viewport now. */
export const screenshot: Effect.Effect<Screenshot, PageError, Page> = /*#__PURE__*/ onPage((page) =>
  page.screenshot(undefined, 1)
)
/**
 * A picture of one element, brought into view first, or of one part of the viewport. It shows what of that is in the
 * viewport, as its `box` says: `resize` that first for all of something longer.
 */
export const screenshotOf = /*#__PURE__*/ Effect.fn("effect-browser/Page/screenshotOf")(function*(part: Target | Box) {
  const page = yield* Page
  if (Predicate.isString(part) || !("width" in part)) {
    return yield* page.screenshot((yield* located(part, "picture")).ref, 1)
  }
  const { height, width, x, y } = part
  // JSON has no word for what is infinite, so Chrome would take a picture of another part.
  const isSomewhere = Array.every([x, y, x + width, y + height], (edge) => Math.abs(edge) < Infinity)
  if (width > 0 && height > 0 && isSomewhere) return yield* page.screenshot(part, 1)
  return yield* couldnt("take a screenshot")(
    new NotUsable({ target: `the part at ${x}, ${y}`, because: "hidden" })
  )
})
/**
 * The page live: a picture at once, and one each time it paints. A slow reader skips to the newest, unless `Stream.buffer`
 * keeps the rest for it.
 */
export const screencast: Stream.Stream<Screenshot, PageError, Page> = /*#__PURE__*/ following((page) => page.screencast)
/**
 * What visibly changes from now on, element by element, with the act it followed. It tells of the whole page, out of view too,
 * but not of a new title alone: `Page.follow(Page.title)` does.
 */
export const changes: Stream.Stream<Change, PageError, Page> = /*#__PURE__*/ following((page) => page.changes)
/** Navigations, new tabs, dialogs, requests, acts and page errors from now on, on the clock that stamps screenshots. */
export const events: Stream.Stream<PageEvent, never, Page> = /*#__PURE__*/ following((page) => page.events)

// Which page. Each of these is a layer: provide it to an effect, and the effect works on that page.

/** A new tab, each time it is provided. It is closed when the effect ends. */
export const layer: Layer.Layer<Page, PageError, Browser> = /*#__PURE__*/ Layer.fresh(
  /*#__PURE__*/ Layer.effect(Page, /*#__PURE__*/ Effect.flatMap(Browser, (browser) => browser.newPage))
)
/** Nothing says which of two clicks a tab came from. So only one at a time waits for a tab that a page opens. */
const opening = /*#__PURE__*/ new WeakMap<Tab, Semaphore.Semaphore>()
/**
 * The tab that `open` opens, such as a click on a link, once it is ready. Each time it is provided, `open` runs first, and
 * the tab is closed when the effect ends. Of several at once on one page, each runs once the one before has its tab.
 */
export const layerOpenedBy = <A, E, R>(
  open: Effect.Effect<A, E, R>
): Layer.Layer<Page, E | PageError, R | Page | Browser> =>
  Layer.fresh(Layer.effect(
    Page,
    Effect.gen(function*() {
      const browser = yield* Browser
      const from = yield* Page
      const turn = opening.get(from) ?? Semaphore.makeUnsafe(1)
      opening.set(from, turn)
      const page = yield* turn.withPermit(Effect.gen(function*() {
        const opens = next(Stream.filter(browser.opened, ({ opener }) => opener === from.id))
        const opened = yield* Effect.forkScoped(opens, { startImmediately: true })
        yield* open
        const failed = couldnt("follow it to a new tab")
        return yield* Fiber.join(opened).pipe(
          Effect.raceFirst(Effect.flatMap(browser.lost, failed)),
          Effect.timeoutOrElse({
            duration: yield* Patience,
            orElse: () => failed(new NotFound({ target: "a new tab", closest: [] }))
          })
        )
      }))
      yield* Effect.addFinalizer(() => ending(page.close))
      yield* Effect.provideService(ready, Page, page)
      return page
    })
  ))
/** The open tab with this id. It stays open. */
export const layerId = (id: Id): Layer.Layer<Page, PageError, Browser> =>
  Layer.fresh(Layer.effect(
    Page,
    Effect.gen(function*() {
      const { pages } = yield* Browser
      return yield* Option.match(Array.findFirst(yield* pages, (page) => page.id === id), {
        onNone: () => couldnt(`go on in the tab ${id}`)(new PageGone({ because: "closed" })),
        onSome: Effect.succeed
      })
    })
  ))

// Chrome's own protocol

/**
 * Runs a function in every document this tab loads from now on, before the document's own scripts. In a window that a page
 * opens for its own site, Chrome runs it before that document is there: what it puts on `globalThis` stays, and what it does
 * to `document` doesn't.
 */
export const addInitScript = /*#__PURE__*/ Effect.fn("effect-browser/Page/addInitScript")(
  <Args extends ReadonlyArray<Schema.Json>>(run: (...args: Args) => unknown, ...args: Args) =>
    onPage((page) => page.addInitScript(call(run, ...args)))
)
/** Sends a command of Chrome's protocol to this tab. Guards don't see it, and it doesn't wait its turn. */
export const send: Send<PageError, Page> = (method, ...params) => onPage((page) => page.send(method, ...params))
/**
 * Events of Chrome's protocol from this tab. What Chrome waits on, such as `Fetch.authRequired` after a `Fetch.enable`, is
 * yours to answer with `send` for as long as you follow it. Only dialogs are answered as ever.
 */
export const on: Follow<PageError, Page> = <K extends keyof Events>(event: K) => following((page) => page.on(event))
