/** One tab of a test's browser, as a `Page`: made-up documents, with no picture and no network. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Exit from "effect/Exit"
import * as FiberSet from "effect/FiberSet"
import * as Formatter from "effect/Formatter"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type * as Take from "effect/Take"
import type * as HappyDom from "happy-dom"
import { format } from "../../Act.ts"
import { CommandFailed, NotFound, PageGone, type Reason, ScriptThrew } from "../../PageError.ts"
import type { Target } from "../page/actTypes.ts"
import * as Changes from "../page/changes.ts"
import { couldnt } from "../page/couldnt.ts"
import { isPoint, one } from "../page/find.ts"
import type { Box, Element, Outline, Ref } from "../page/outlineTypes.ts"
import { type Commands, Id, PageEvent, Screenshot, type Tab } from "../page/pageTypes.ts"
import * as Performing from "../page/performing.ts"
import type { Rules } from "../page/requests.ts"
import * as Time from "../page/time.ts"
import * as Tree from "../page/tree.ts"
import { trusted } from "../page/trusted.ts"
import { type Gate, owning } from "../page/turns.ts"
import * as Document from "./document.ts"
import * as Input from "./input.ts"
import * as Network from "./network.ts"
import * as Visits from "./visits.ts"

/** What the tabs of one test browser share. */
export interface Shared {
  readonly Window: typeof HappyDom.Window
  /** The HTML of each address. */
  readonly site: ReadonlyMap<string, string>
  readonly rules: Rules
  readonly gate: Gate
  readonly scope: Scope.Scope
  readonly setups: ReadonlySet<(tab: Tab) => Effect.Effect<void, never, Scope.Scope>>
  readonly tabs: Set<Tab>
  readonly opened: PubSub.PubSub<Tab>
  /** What has been done so far, in words. */
  readonly done: Array<string>
  /** The numbers of the last tab and the last element. */
  readonly last: { tab: number; ref: number }
}
interface Open {
  readonly page: Tab
  readonly visit: Visits.Visits["visit"]
}

const viewport = { x: 0, y: 0, width: 1, height: 1 }
/** One white pixel. */
const blank = /*#__PURE__*/ Result.getOrElse(
  /*#__PURE__*/ Base64.decode(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z"
  ),
  () => new Uint8Array()
)
const readJson = /*#__PURE__*/ Schema.decodeUnknownOption(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
/** A value as it comes out of a real browser: only what JSON can say of it. */
const plain = (value: unknown) => Option.getOrUndefined(readJson(Formatter.formatJson(value)))
const isSame = (one: Outline, other: Outline) => Formatter.formatJson(one) === Formatter.formatJson(other)
/** What a tab shows, unless it is closed. */
const whileOpen = (shown: Outline | PageGone) => "_tag" in shown ? Effect.fail(shown) : Effect.succeed(shown)
export const cannot = (method: string) =>
  Effect.fail(new CommandFailed({ method, message: "a test browser has no Chrome" }))

export const make: (shared: Shared, opener?: Id) => Effect.Effect<Open> = /*#__PURE__*/ Effect.fnUntraced(
  function*(shared, opener) {
    const { done, gate, last, opened, rules, scope, setups, site, tabs } = shared
    const id = Id.make(`test-${++last.tab}`)
    const events = yield* PubSub.unbounded<Take.Take<PageEvent>>()
    const nothing = Tree.make({ url: "about:blank", title: "", root: undefined })
    const shown = yield* SubscriptionRef.make<Outline | PageGone>(nothing)
    const outline = Effect.flatMap(SubscriptionRef.get(shown), whileOpen)
    const running = Effect.asVoid(outline)
    const scripts: Array<string> = []
    const answering = Network.make(rules, site)
    const run = yield* Scope.provide(FiberSet.makeRuntimePromise(), scope)
    const fetching = Network.fetching(answering)
    const open = Document.opening(shared.Window, scripts, (request, window) => run(fetching(request, window)))
    const turns = gate.page()
    let lastAct: Changes.Done | undefined

    const tell: Performing.Tell = (event) =>
      Effect.flatMap(Time.now, (at) => PubSub.publish(events, [event({ at, page: id })]))
    const look = Effect.suspend(() => {
      const seen = ask("read", last.ref)
      last.ref = seen.last
      const next = Tree.make(seen)
      // A read may look too. Were that a change, whoever reads after each change would do so for ever.
      const isNews = (now: Outline) => !isSame(now, next) || Array.isReadonlyArrayNonEmpty(Tree.glimpsed(now, next))
      return SubscriptionRef.updateSome(
        shown,
        (now) => "_tag" in now || !isNews(now) ? Option.none() : Option.some(next)
      )
    })

    // Going places

    const visits: Visits.Visits = Visits.make({
      answering,
      running,
      open,
      blank: open("about:blank", ""),
      arrived: Effect.fnUntraced(function*(url: string, sameDocument: boolean) {
        yield* look
        yield* tell((on) => PageEvent.cases.Navigated.make({ ...on, url, sameDocument }))
        if (!sameDocument) yield* tell((on) => PageEvent.cases.Loaded.make(on))
      })
    })
    const { ask, does } = Document.make(visits.now)
    /** Goes where the last input leads, in this tab or in one of its own. */
    const follow = Effect.gen(function*() {
      yield* look
      const lead = yield* does("lead")
      if (lead === undefined) return
      if ("cannot" in lead) {
        return yield* new CommandFailed({ method: "TestBrowser", message: `a test browser can't ${lead.cannot}` })
      }
      if (!lead.opensTab) return yield* visits.visit(lead.url, lead.body)
      const other = yield* make(shared, id)
      yield* tell((on) => PageEvent.cases.OpenedTab.make({ ...on, tab: other.page.id }))
      yield* other.visit(lead.url, lead.body)
    })

    // Acting

    const aim = Effect.fnUntraced(function*(target: Target | "cursor" | "enter"): Effect.fn.Return<Element, Reason> {
      const seen = yield* outline
      if (target === "cursor" || target === "enter") {
        return Tree.meant(seen, ask("focused", last.ref), { isEnter: target === "enter" })
      }
      if (isPoint(target)) return Tree.meant(seen, undefined, { point: target })
      // Nothing here changes by itself, so what isn't there now never will be.
      const [, { ref }] = yield* one({ outlines: Stream.make(seen), settled: Effect.void }, target, 0)
      return Tree.meant(seen, ref, { ref })
    })
    const input = Input.make({ ask, does }, visits)

    const evaluate = (expression: string) =>
      Effect.tryPromise({
        try: () => Promise.resolve(trusted<unknown>(visits.now().eval(expression))),
        catch: (error) => {
          const message = Predicate.hasProperty(error, "message") ? error.message : error
          return new ScriptThrew({ message: globalThis.String(message) })
        }
      }).pipe(Effect.map(plain), Effect.tap(follow))
    const pictured = (box: Box) =>
      Effect.map(Time.now, (shownAt) => new Screenshot({ mediaType: "image/jpeg", data: blank, box, shownAt }))
    /** Nothing has a size here, so an element's picture is as large as the window. */
    const screenshot = (part: Ref | Box = viewport) => {
      if (!Predicate.isString(part)) return Effect.andThen(running, pictured(part))
      return Effect.flatMap(outline, ({ root }) =>
        Option.isSome(Tree.pathTo(root, part))
          ? pictured(viewport)
          : Effect.fail(new NotFound({ target: part, closest: [] })))
    }
    /** A read waits for the acts before it. */
    const reading = <A>(tried: string, effect: Effect.Effect<A, Reason>) =>
      turns.acted.pipe(Effect.andThen(running), Effect.andThen(effect), Effect.mapError(couldnt(tried)))
    const outlines = Stream.mapEffect(SubscriptionRef.changes(shown), whileOpen)
    const address = Effect.map(outline, ({ url }) => url)
    const page: Tab = {
      id,
      opener,
      hold: gate.hold,
      perform: Performing.make({
        aim,
        carryOut: (...asked) => running.pipe(Effect.andThen(input(...asked)), Effect.andThen(follow)),
        tell,
        turns,
        page: () => page,
        ready: Effect.void,
        url: address,
        urlToLeave: address,
        did: (now) => {
          // It is told twice of an act that takes a while.
          if (lastAct?.act !== now.act) done.push(format(now.act))
          lastAct = now
        }
      }),
      outlines: Stream.unwrap(Effect.as(turns.acted, outlines)).pipe(Stream.mapError(couldnt("read the page"))),
      settled: reading("wait until the page has settled", Effect.void),
      still: reading("wait until the picture is still", Effect.void),
      evaluate: (expression) => reading("run a function in the page", evaluate(expression)),
      screenshot: (part) => Effect.mapError(screenshot(part), couldnt("take a screenshot")),
      screencast: Stream.fromEffect(pictured(viewport)).pipe(
        Stream.concat(Stream.drain(outlines)),
        Stream.mapError(couldnt("follow the picture"))
      ),
      changes: Stream.mapError(Changes.follow(outlines, () => lastAct), couldnt("follow the changes")),
      events: Stream.fromPubSubTake(events),
      close: Effect.gen(function*() {
        if (!tabs.delete(page)) return
        yield* SubscriptionRef.set(shown, new PageGone({ because: "closed" }))
        yield* tell((on) => PageEvent.cases.Closed.make({ ...on, because: "closed" }))
        yield* PubSub.end(events, Exit.void)
      }),
      addInitScript: (source) =>
        Effect.map(Effect.mapError(running, couldnt("add an init script")), () => {
          scripts.push(source)
        }),
      // A page's own scripts don't run here, so none would notice the size of the window or a key that is held.
      send: (method, ..._) =>
        Effect.andThen(
          running,
          String.startsWith(method, "Emulation.") || method === "Input.dispatchKeyEvent"
            ? Effect.succeed(trusted<Commands[typeof method]["returnType"]>({}))
            : cannot(method)
        ).pipe(Effect.mapError(couldnt(`send ${method}`))),
      on: (event) => Stream.mapError(Stream.drain(outlines), couldnt(`follow ${event}`))
    }
    tabs.add(page)
    for (const setup of setups) yield* setup(page).pipe(owning(id), Scope.provide(scope))
    yield* PubSub.publish(opened, page)
    return { page, visit: visits.visit }
  }
)
