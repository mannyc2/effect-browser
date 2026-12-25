/** One tab of a test's browser, as a `Page`: made-up documents, with no picture and no network. */
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Formatter from "effect/Formatter"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type * as HappyDom from "happy-dom"
import { format } from "../../Act.ts"
import { CommandFailed, NotFound, NotLoaded, NotUsable, type Reason, ScriptThrew } from "../../PageError.ts"
import type { Ability, World } from "../document/documentTypes.ts"
import { type Pretend, pretend } from "../document/pretend.ts"
import * as Script from "../document/script.ts"
import { Act, type Target } from "../page/actTypes.ts"
import { withoutSecrets } from "../page/addresses.ts"
import * as Changes from "../page/changes.ts"
import { couldnt } from "../page/couldnt.ts"
import { isPoint, one } from "../page/find.ts"
import * as Keys from "../page/keys.ts"
import type { Box, Element, Outline, Ref } from "../page/outlineTypes.ts"
import { type Commands, Id, PageEvent, Screenshot, type Tab } from "../page/pageTypes.ts"
import * as Performing from "../page/performing.ts"
import { block, pass, type Rules } from "../page/requests.ts"
import { call } from "../page/source.ts"
import { quoted, titled } from "../page/text.ts"
import * as Tree from "../page/tree.ts"
import { trusted } from "../page/trusted.ts"
import { type Gate, makeTurns, owning } from "../page/turns.ts"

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
  readonly visit: (url: string) => Effect.Effect<void, Reason>
}

const pretending = "effectBrowserPretend"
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
const written = (text: string | Redacted.Redacted) => Redacted.isRedacted(text) ? Redacted.value(text) : text
export const cannot = (method: string) =>
  Effect.fail(new CommandFailed({ method, message: "a test browser has no Chrome" }))

export const make: (shared: Shared, opener?: Id) => Effect.Effect<Open> = /*#__PURE__*/ Effect.fnUntraced(
  function*(shared, opener) {
    const { done, gate, last, opened, rules, scope, setups, site, tabs } = shared
    const id = Id.make(`test-${++last.tab}`)
    const events = yield* PubSub.unbounded<PageEvent>()
    const nothing = Tree.make({ url: "about:blank", title: "", root: undefined })
    const shown = yield* SubscriptionRef.make<Outline>(nothing)
    const scripts: Array<string> = []
    const visited: Array<string> = []
    const turns = makeTurns(gate)
    const open = (url: string, html: string) => {
      const window = new shared.Window({ url })
      window.document.write(`${html}<style>[hidden]{display:none}</style>`)
      window.eval(Array.join([Script.source(""), call(pretend, pretending, Script.name), ...scripts], ";\n"))
      return window
    }
    let window = open("about:blank", "")
    let lastAct: Changes.Done | undefined

    const tell: Performing.Tell = (event) =>
      Effect.flatMap(DateTime.now, (at) => PubSub.publish(events, event({ at, page: id })))
    const ask = <K extends keyof World>(method: K, ...args: Parameters<World[K]>) =>
      trusted<ReturnType<World[K]>>(window.eval(Script.ask(method, ...args)))
    const does = <K extends keyof Pretend>(method: K, ...args: Parameters<Pretend[K]>) => {
      const given = Array.map(args, (arg) => Formatter.formatJson(arg))
      return trusted<ReturnType<Pretend[K]>>(window.eval(`${pretending}.${method}(${Array.join(given, ", ")})`))
    }
    const look = Effect.suspend(() => {
      const seen = ask("read", last.ref)
      last.ref = seen.last
      return SubscriptionRef.set(shown, Tree.make(seen))
    })

    // Going places

    const load = Effect.fnUntraced(function*(url: string): Effect.fn.Return<void, Reason> {
      const notLoaded = (why: string) => new NotLoaded({ url: withoutSecrets(url), why })
      const { href } = yield* Effect.fromResult(Url.fromString(url)).pipe(
        Effect.mapError(() => notLoaded("this is no address"))
      )
      const asked = { request: { url: href, method: "GET", headers: {} }, resourceType: "Document" } as const
      const read = (answer: HttpServerResponse.HttpServerResponse): Effect.Effect<string | undefined, NotLoaded> => {
        if (answer === block) return Effect.fail(notLoaded("a rule blocks it"))
        if (answer === pass) return Effect.succeed(site.get(String.replace(href, /[?#].*/s, "")))
        return Effect.promise(() => HttpServerResponse.toWeb(answer).text())
      }
      const html = yield* Effect.scoped(Effect.flatMap(rules.answerTo(asked), read))
      if (html === undefined) return yield* notLoaded("the test has no page there")
      window = open(href, html)
      yield* look
      yield* tell((on) => PageEvent.cases.Navigated.make({ ...on, url: href, sameDocument: false }))
      yield* tell((on) => PageEvent.cases.Loaded.make(on))
    })
    const visit = (url: string) => Effect.andThen(load(url), Effect.sync(() => visited.push(url)))
    const back = Effect.fnUntraced(function*(reached: Effect.Effect<void>) {
      const before = Array.get(visited, visited.length - 2)
      if (Option.isNone(before)) return yield* new NotLoaded({ url: "the page before this one", why: "there is none" })
      yield* reached
      visited.pop()
      yield* load(before.value)
    })
    /** Goes where the last input leads, in this tab or in one of its own. */
    const follow = Effect.gen(function*() {
      yield* look
      const lead = does("lead")
      if (lead === undefined) return
      if (!lead.opensTab) return yield* visit(lead.url)
      const other = yield* make(shared, id)
      yield* tell((on) => PageEvent.cases.OpenedTab.make({ ...on, tab: other.page.id }))
      yield* other.visit(lead.url)
    })

    // Acting

    const aim = Effect.fnUntraced(function*(target: Target | "cursor"): Effect.fn.Return<Element, Reason> {
      const outline = yield* SubscriptionRef.get(shown)
      const pathOf = (ref: string | undefined): Tree.Path => {
        const path = ref === undefined ? Option.none() : Tree.pathTo(outline.root, Tree.refOf(ref))
        return Option.getOrElse(path, (): Tree.Path => [outline.root])
      }
      if (target === "cursor") return Tree.elementAt(pathOf(ask("focused", last.ref)), outline.url)
      if (isPoint(target)) return Tree.elementAt([outline.root], outline.url, { point: target })
      // Nothing here changes by itself, so what isn't there now never will be.
      const [, { ref }] = yield* one({ outlines: Stream.make(outline), settled: Effect.void }, target, 0)
      return Tree.elementAt(pathOf(ref), outline.url)
    })
    const canTake = ({ name, ref, role }: Element, can: Ability): Effect.Effect<void, Reason> => {
      const because = ask("unfit", ref, can)
      return because === undefined
        ? Effect.void
        : Effect.fail(new NotUsable({ target: titled(role, name), because }))
    }
    const carryOut: Performing.Doing["carryOut"] = Effect.fnUntraced(function*(act, _, reached) {
      /** Input to an element, which it has to be able to take. */
      const input = (element: Element, can: Ability, run: () => void) =>
        canTake(element, can).pipe(Effect.andThen(reached), Effect.andThen(Effect.sync(run)))
      const typed = (run: () => void) => Effect.andThen(reached, Effect.sync(run))
      yield* Act.match(act, {
        Goto: ({ to }) => Effect.andThen(visit(to), reached),
        Back: () => back(reached),
        Reload: () => Effect.andThen(reached, load(Option.getOrElse(Array.last(visited), () => "about:blank"))),
        Click: ({ button, count, element }) => input(element, "click", () => does("click", element.ref, button, count)),
        Hover: ({ element }) => input(element, "click", () => does("hover", element.ref)),
        Drag: ({ element, to }) => input(element, "click", () => does("drag", element.ref, to.ref)),
        Fill: ({ element, text }) =>
          input(element, "fill", () => {
            does("fill", element.ref, written(text))
            ask("focus", element.ref, Redacted.isRedacted(text))
          }),
        Type: ({ element, text }) => {
          const type = () => does("type", written(text))
          if (ask("unfit", element.ref, "fill") === "disabled") return input(element, "fill", type)
          return /[ \n]/.test(written(text)) ? input(element, "type", type) : typed(type)
        },
        Press: ({ keys }) =>
          Effect.flatMap(
            Keys.chord(keys),
            (all) => typed(() => does("press", Array.lastNonEmpty(all), all.length === 1))
          ),
        Scroll: () => reached,
        Select: Effect.fnUntraced(function*({ element, options }) {
          yield* canTake(element, "select")
          yield* reached
          const labels = ask("choose", element.ref, options)
          if (labels === undefined) return
          const target = `the option ${Array.join(Array.map(options, quoted), ", ")}`
          return yield* new NotFound({ target, closest: labels })
        })
      })
      yield* follow
    })

    const evaluate = (expression: string) =>
      Effect.tryPromise({
        try: () => Promise.resolve(trusted<unknown>(window.eval(expression))),
        catch: (error) => {
          const message = Predicate.hasProperty(error, "message") ? error.message : error
          return new ScriptThrew({ message: globalThis.String(message) })
        }
      }).pipe(Effect.map(plain), Effect.tap(look))
    const pictured = (box: Box) =>
      Effect.map(DateTime.now, (shownAt) => new Screenshot({ mediaType: "image/jpeg", data: blank, box, shownAt }))
    /** Nothing has a size here, so an element's picture is as large as the window. */
    const screenshot = (part: Ref | Box = viewport) => {
      if (!Predicate.isString(part)) return pictured(part)
      return Effect.flatMap(SubscriptionRef.get(shown), ({ root }) =>
        Option.isSome(Tree.pathTo(root, part))
          ? pictured(viewport)
          : couldnt("take a screenshot")(new NotFound({ target: part, closest: [] })))
    }
    const page: Tab = {
      id,
      opener,
      hold: gate.hold,
      perform: Performing.make({
        aim,
        carryOut,
        tell,
        turns,
        page: () => page,
        ready: Effect.void,
        url: Effect.map(SubscriptionRef.get(shown), ({ url }) => url),
        did: (now) => {
          // It is told twice of an act that takes a while.
          if (lastAct?.act !== now.act) done.push(format(now.act))
          lastAct = now
        }
      }),
      outlines: Stream.unwrap(Effect.as(turns.acted, SubscriptionRef.changes(shown))),
      settled: turns.acted,
      still: turns.acted,
      evaluate: (expression) =>
        Effect.andThen(turns.acted, Effect.mapError(evaluate(expression), couldnt("run a function in the page"))),
      screenshot,
      screencast: Stream.concat(Stream.fromEffect(pictured(viewport)), Stream.never),
      changes: Changes.follow(SubscriptionRef.changes(shown), () => lastAct),
      events: Stream.fromPubSub(events),
      close: Effect.andThen(
        Effect.sync(() => tabs.delete(page)),
        tell((on) => PageEvent.cases.Closed.make({ ...on, because: "closed" }))
      ),
      addInitScript: (source) => Effect.sync(() => scripts.push(source)),
      // A page's own scripts don't run here, so none would notice the size of the window or a key that is held.
      send: (method, ..._) =>
        String.startsWith(method, "Emulation.") || method === "Input.dispatchKeyEvent"
          ? Effect.succeed(trusted<Commands[typeof method]["returnType"]>({}))
          : Effect.mapError(cannot(method), couldnt(`send ${method}`)),
      on: () => Stream.never
    }
    tabs.add(page)
    for (const setup of setups) yield* setup(page).pipe(owning(id), Scope.provide(scope))
    yield* PubSub.publish(opened, page)
    return { page, visit }
  }
)
