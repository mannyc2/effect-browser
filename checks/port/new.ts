// @effect-diagnostics unknownInEffectCatch:off
/** The driver over this repository's library. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import * as lib from "effect-browser"
import { Act, Browser, Locator, Outline, Page, PageError, Presentation, Walk } from "effect-browser"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import { FetchHttpClient, HttpServerResponse } from "effect/http"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as Driver from "./driver.ts"
import { Failure, isFound, isPoint } from "./driver.ts"

const reasons: Record<PageError.Reason["_tag"], Driver.Reason> = {
  NotFound: "not found",
  Ambiguous: "ambiguous",
  NotUsable: "not usable",
  Refused: "refused",
  NotLoaded: "not loaded",
  ScriptThrew: "threw",
  PageGone: "page gone",
  CommandFailed: "other",
  BrowserLost: "browser lost"
}
/** As the README keeps a walk in a file. */
const Kept = Schema.fromJsonString(Walk.Walk)
const failureOf = (cause: Cause.Cause<unknown>): Failure => {
  if (Cause.hasInterruptsOnly(cause)) return new Failure("canceled", true, "canceled", cause)
  const error: any = Cause.squash(cause)
  if (error instanceof Failure) return error
  if (error?._tag === "WalkStopped") {
    const { left, reason } = error as Walk.WalkStopped
    const failure = failureOf(Cause.fail(reason))
    failure.left = Schema.encodeSync(Kept)(left)
    return failure
  }
  if (error?._tag === "PageError") {
    const { reachedPage, reason } = error as PageError.PageError
    const why = reason._tag === "PageGone" && reason.because === "crashed" ? "crashed" : reasons[reason._tag]
    return new Failure(why, reachedPage, error.message, error)
  }
  if (error?._tag === "BrowserLost" || error?._tag === "ChromiumError") {
    return new Failure("browser lost", false, error.message, error)
  }
  if (error?._tag === "TimeoutError") return new Failure("timeout", true, error.message, error)
  return new Failure("other", false, Cause.pretty(cause), error)
}

const locator = (query: Driver.Query): Locator.Locator => {
  const parts: Array<Locator.Locator> = []
  if (query.role !== undefined) {
    // Only controls, headings, rows and cells have their text as a name, as the README says.
    const role = query.role as Parameters<typeof Locator.role>[0]
    parts.push(query.name === undefined ? Locator.role(role) : Locator.role(role, { name: query.name }))
  } else if (query.name !== undefined) {
    const { name } = query
    const isMeant = (own: string) => typeof name === "string" ? own === name : name.test(own)
    parts.push(Locator.make(`what is called ${name}`, (root): ReadonlyArray<any> => {
      const named = (node: Outline.Node): ReadonlyArray<Outline.Node> => [
        ...(node.role !== "" && isMeant(node.name) ? [node] : []),
        ...node.children.flatMap((child) => child.tag === undefined ? [] : named(child))
      ]
      return named(root as unknown as Outline.Node)
    }))
  }
  if (query.label !== undefined) parts.push(Locator.label(query.label))
  if (query.testId !== undefined) parts.push(Locator.testId(query.testId))
  if (query.text !== undefined) {
    parts.push(
      parts.length === 0 ?
        Locator.text(query.text) :
        Locator.make(`showing ${query.text}`, (root) =>
          Locator.all(root, parts[0]!).filter((node) => {
            const own = Locator.textOf(node).trim()
            return typeof query.text === "string" ? own === query.text : query.text!.test(own)
          }))
    )
    if (parts.length > 1) return parts.at(-1)!
  }
  return parts.reduce((all, one) => all.pipe(Locator.and(one)))
}
const target = (one: Driver.Target): Act.Target => {
  if (typeof one === "string") return locator({ name: one })
  if (isFound(one)) return one.handle as Act.Target
  return isPoint(one) ? one : locator(one)
}
const asked = (act: Act.Act): Driver.Asked => {
  const element = "element" in act ? act.element : "over" in act ? act.over : undefined
  return {
    kind: act._tag.toLowerCase() as Driver.Asked["kind"],
    role: element?.role ?? "",
    name: element?.name ?? "",
    text: "text" in act ? Redacted.isRedacted(act.text) ? String(act.text) : act.text : undefined,
    address: act._tag === "Goto" ? act.to : element?.leadsTo,
    raw: act
  }
}

export const driver = (chrome: string): Driver.Driver => ({
  name: "new",
  open: (options, use) => {
    process.env["CHROMIUM_PATH"] = chrome
    const program = Effect.scoped(Effect.gen(function*() {
      type Whole = Context.Context<Browser.Browser | Page.Page | Scope.Scope>
      const runIn =
        (context: Whole) => <A>(effect: Effect.Effect<A, unknown, any> | unknown, on?: Driver.Page): Driver.Task<A> => {
          const at = on === undefined ? context : Context.add(context, Page.Page, on.raw)
          const fiber = Effect.runForkWith(at as Context.Context<any>)(effect as Effect.Effect<A, unknown, any>)
          const done = Effect.runPromise(Fiber.await(fiber)).then((exit) => {
            if (Exit.isSuccess(exit)) return exit.value
            throw failureOf(exit.cause)
          })
          done.catch(() => {}) // a canceled one that nobody awaits
          return Object.assign(done, { cancel: () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => {}) })
        }
      const all = runIn(yield* Effect.context<Browser.Browser | Page.Page | Scope.Scope>())
      const run = all
      const page = (raw: Page.Tab, run = all): Driver.Page => {
        const self: Driver.Page = {
          id: raw.id,
          goto: (url) => run(Page.goto(url), self),
          back: () => run(Page.back, self),
          reload: () => run(Page.reload, self),
          close: () => run(Page.close, self),
          click: (on, options) => run(Page.click(target(on), options), self),
          hover: (on) => run(Page.hover(target(on)), self),
          drag: (from, to) => run(Page.drag(target(from), target(to)), self),
          fill: (field, text, options) =>
            run(Page.fill(target(field), options?.secret === true ? Redacted.make(text) : text), self),
          type: (text, options) => run(Page.type(options?.secret === true ? Redacted.make(text) : text), self),
          press: (keys) => run(Page.press(keys), self),
          select: (field, ...labels) => run(Page.select(target(field), ...labels), self),
          scroll: ({ over, x, y }) => run(Page.scroll({ x, y, over: over === undefined ? over : target(over) }), self),
          find: (query) =>
            run(
              Effect.map(Page.find(locator(query)), (nodes) =>
                nodes.map((node): Driver.Found => {
                  const { box, inView, name, props, role } = node as Outline.Node
                  return { role, name, value: props.value, checked: props.checked, box, inView, handle: node }
                })),
              self
            ),
          waitFor: (query, { gone = false, within = 10_000 } = {}) =>
            run(
              Effect.map(
                Effect.timeoutOption(gone ? Page.waitForGone(locator(query)) : Page.waitFor(locator(query)), within),
                Option.isSome
              ),
              self
            ),
          outline: () => run(Effect.map(Page.outline, (outline) => Outline.format(outline)), self),
          text: () => run(Page.text, self),
          url: () => run(Page.url, self),
          title: () => run(Page.title, self),
          evaluate: (f, arg) =>
            run((Page.evaluate as any)(Schema.Unknown, f, ...(arg === undefined ? [] : [arg])), self) as any,
          screenshot: (part) =>
            run(
              Effect.map(part === undefined ? Page.screenshot : Page.screenshotOf(part), (shot) => ({
                type: shot.mediaType,
                data: shot.data,
                shownAt: shot.shownAt.epochMilliseconds
              })),
              self
            ),
          raw
        }
        return self
      }
      const browser = yield* Browser.Browser
      const first = page(yield* Page.Page)
      const self: Driver.Browser = {
        page: first,
        pages: () => run(Effect.map(Browser.pages, (all) => all.map((one) => one.id === first.id ? first : page(one)))),
        newPage: (url) =>
          run(Effect.gen(function*() {
            const tab = page(yield* browser.newPage)
            if (url !== undefined) yield* Effect.provideService(Page.goto(url), Page.Page, tab.raw)
            return tab
          })),
        lost: run(Browser.lost).then(() => {}),
        record: (use) =>
          run(Effect.gen(function*() {
            const tab = yield* browser.newPage
            const program = Effect.gen(function*() {
              const inside = runIn(yield* Effect.context<Browser.Browser | Page.Page | Scope.Scope>())
              yield* Effect.tryPromise({ try: () => use(page(tab, inside)), catch: (error) => error })
            })
            const [, walk] = yield* Effect.provideService(Walk.record(program), Page.Page, tab)
            return yield* Schema.encodeEffect(Kept)(walk)
          })),
        replay: (on, kept, { address, texts } = {}) =>
          run(
            Effect.gen(function*() {
              const walk = yield* Schema.decodeEffect(Kept)(kept)
              const whole = address === undefined ?
                walk :
                walk.map((step) =>
                  step.act._tag === "Goto" && step.act.to.includes("<redacted>")
                    ? { ...step, act: { ...step.act, to: address } }
                    : step
                )
              return page(yield* Walk.replay(whole, texts))
            }),
            on
          ),
        suspended: (use) => run(Act.pauseUntil(Effect.tryPromise({ try: use, catch: (error) => error }))),
        raw: browser,
        lib: { ...lib, Chromium, Effect, Stream, Schema, Option, Scope, Layer, Context, Cause, Exit, Fiber, Redacted },
        run
      }
      self.lost.catch(() => {})
      return yield* Effect.tryPromise({ try: () => use(self), catch: (error) => error })
    }))

    // A program is piped through how it is done, as the README has it.
    let piped: Effect.Effect<any, unknown, Browser.Browser | Page.Page> = program
    const { guard, init, presented, requests, viewport } = options
    if (presented === true) piped = Presentation.perform(piped)
    if (guard !== undefined) {
      piped = Act.guard(
        piped,
        (act) =>
          Effect.flatMap(
            Effect.promise(() => guard(asked(act))),
            (answer) => answer === true ? Effect.void : Act.refuse(answer)
          )
      )
    }
    for (const pattern of requests?.patterns ?? []) {
      piped = Browser.onRequest(piped, pattern, (request) =>
        Effect.gen(function*() {
          const body = yield* Effect.context<never>()
          const answer = yield* Effect.promise(() =>
            requests!.decide({
              url: request.url,
              method: request.method,
              body: () => Effect.runPromiseWith(body)(Effect.orDie(request.text))
            })
          )
          if (answer === "pass") return yield* Browser.pass
          if (answer === "block") return yield* Browser.block
          const { body: text, status = 200, type = "text/html" } = answer
          return HttpServerResponse.text(text, { status, contentType: type })
        }))
    }
    for (const source of init ?? []) {
      piped = Browser.onPage(piped, Effect.flatMap(Page.Page, (page) => page.addInitScript(source)))
    }
    if (viewport !== undefined) piped = Browser.onPage(piped, Page.resize(viewport))
    const patient = Effect.provideService(piped, Page.Patience, options.patience ?? 5000)
    // A Chromium that isn't installed gets no sandbox on many Linuxes. The old launcher went without one by itself; for this one
    // the README has a program add the flag.
    const local = /google-chrome/.test(chrome) ?
      Chromium.layer :
      Layer.unwrap(Effect.map(Chromium.headless, (command) =>
        Chromium.layerCommand(
          command._tag === "StandardCommand"
            ? ChildProcess.make(command.command, [...command.args, "--no-sandbox"])
            : command
        )))
    const reached: Effect.Effect<any, unknown, any> = options.endpoint === undefined
      ? Effect.provide(patient, local)
      : Effect.provide(patient, Browser.layerUrl(options.endpoint))
    const provided = reached.pipe(
      Effect.provide(NodeServices.layer),
      Effect.provide(FetchHttpClient.layer),
      Effect.provide(Logger.layer([]))
    )
    return Effect.runPromiseExit(provided as Effect.Effect<any, unknown>).then((exit) => {
      if (Exit.isSuccess(exit)) return exit.value
      const error = Cause.squash(exit.cause)
      throw error instanceof Error && !("_tag" in error) ? error : failureOf(exit.cause)
    })
  }
})
