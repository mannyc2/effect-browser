/**
 * The driver over the library before this one, effect-agent-browserbase at a98b3660, from a folder beside this repository's
 * worktrees or from where `PORT_OLD` says, once `bun install` and `vp pack` ran there. It is loaded as it stands there, so
 * nothing here has its types.
 */
import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import * as Driver from "./driver.ts"
import { Failure, isFound, isPoint } from "./driver.ts"

const root = process.env["PORT_OLD"] ?? resolve(fileURLToPath(import.meta.url), "../../../../port-old")
const load = (path: string): Promise<any> => import(pathToFileURL(join(root, path)).href)
const effect = await load("node_modules/effect/dist/index.js")
const { Cause, Context, Effect, Exit, Fiber, Schema, Stream } = effect
const lib = {
  ...effect,
  ...await load("packages/browser/dist/index.mjs"),
  Cdp: await load("packages/browser/dist/Cdp.mjs"),
  ...await load("packages/browser/dist/timeline/index.mjs"),
  ...await load("packages/browser/dist/presentation/index.mjs"),
  ...await load("packages/browser/dist/supervisor/index.mjs"),
  ...await load("packages/browser/dist/ai/index.mjs"),
  ...await load("packages/browser/dist/walk/index.mjs"),
  testing: await load("packages/browser/dist/testing/index.mjs"),
  Chromium: await load("packages/chromium/dist/Chromium.mjs"),
  ai: existsSync(join(root, "node_modules/effect/dist/ai/index.js"))
    ? await load("node_modules/effect/dist/ai/index.js")
    : {}
}
const { Chromium, Frame, Presentation, Snapshot, Text } = lib

const reasons: Record<string, Driver.Reason> = {
  Timeout: "timeout",
  Busy: "busy",
  Suspended: "refused",
  Limit: "busy",
  StaleRef: "stale",
  NotFound: "not found",
  NotActionable: "not usable",
  NavigationFailed: "not loaded",
  InvalidRequest: "invalid",
  PolicyDenied: "refused",
  PolicyTimeout: "timeout",
  Threw: "threw",
  Failed: "other"
}
const closed: Record<string, Driver.Reason> = { page: "page gone", crashed: "crashed" }
const failureOf = (cause: any): Failure => {
  if (Cause.hasInterruptsOnly(cause)) return new Failure("canceled", true, "canceled", cause)
  const error = Cause.squash(cause)
  if (error instanceof Failure) return error
  if (error?._tag === "BrowserError") {
    const { cause: by, _tag } = error.reason
    return new Failure(
      _tag === "Closed" ? closed[by] ?? "browser lost" : reasons[_tag] ?? "other",
      error.dispatched,
      error.message,
      error
    )
  }
  if (error?._tag === "TimeoutError") return new Failure("timeout", true, String(error.message), error)
  return new Failure("other", false, Cause.pretty(cause), error)
}
const kinds: Record<string, Driver.Asked["kind"]> = { Act: "script" }
const stops: Record<string, Driver.Reason> = {
  Missing: "not found",
  Ambiguous: "ambiguous",
  Drifted: "refused",
  Uncertain: "refused"
}
/** A field's name as the old library names the text for it. */
const slotOf = (field: string) => field.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join("-") ?? "input"

export const driver = (chrome: string): Driver.Driver => ({
  name: "old",
  open: (options, use) => {
    const { endpoint, guard, init, patience = 5000, presented, requests, viewport } = options
    const own = {
      ...(viewport !== undefined && { viewport }),
      ...(init !== undefined && { initScripts: init.map((source) => ({ source })) }),
      ...(guard !== undefined && {
        guard: (request: any) =>
          Effect.flatMap(
            Effect.promise(() => {
              const { action } = request
              const isFill = action._tag === "Type" && action.options?.into !== undefined
              return guard({
                kind: isFill ? "fill" : kinds[action._tag] ?? action._tag.toLowerCase(),
                role: request.role ?? "",
                name: request.name ?? "",
                text: request.text,
                address: action._tag === "Goto" ? action.url : request.href ?? request.destination,
                raw: request
              })
            }),
            (answer: true | string) =>
              answer === true ? Effect.void : Effect.fail(new lib.BrowserError.PolicyDenied({ detail: answer }))
          )
      }),
      ...(requests !== undefined && {
        requests: {
          patterns: requests.patterns,
          decide: ({ body, method, url }: any) =>
            Effect.map(
              Effect.promise(() => requests.decide({ url, method, body: () => Promise.resolve(body ?? "") })),
              (answer: Driver.Answer) => {
                if (answer === "pass") return { _tag: "Allowed" }
                if (answer === "block") return { _tag: "Refused", reason: "blocked" }
                const { body, status = 200, type = "text/html" } = answer
                return { _tag: "Fulfilled", status, contentType: `${type}; charset=utf-8`, body }
              }
            )
        }
      }),
      ...options.old
    }
    const program = Effect.scoped(Effect.gen(function*() {
      const plain = yield* endpoint === undefined
        ? Chromium.make({ executablePath: chrome, ...own })
        : lib.Cdp.make({ endpoint, ...own })
      const context = yield* Effect.context()
      const run = (effect: any): Driver.Task<any> => {
        const fiber = Effect.runForkWith(context)(effect)
        const done = (Effect.runPromise(Fiber.await(fiber)) as Promise<any>).then((exit) => {
          if (Exit.isSuccess(exit)) return exit.value
          throw failureOf(exit.cause)
        })
        done.catch(() => {}) // a canceled one that nobody awaits
        return Object.assign(done, { cancel: () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => {}) })
      }
      const browser = plain
      const presenter = presented === true ? yield* Presentation.make() : undefined
      const page = (tab: any): Driver.Page => {
        // The presenter gives another view of the same page. Reading is done on the page itself.
        const acting = presenter === undefined ? tab : presenter.view(tab)
        const query = ({ label, name, role, testId, text }: Driver.Query) => ({
          ...(role !== undefined && { role }),
          ...(name !== undefined && { name }),
          ...(label !== undefined && { name: label }),
          ...(text !== undefined && { text }),
          ...(testId !== undefined && { selector: `[data-testid="${testId}"]` }),
          scope: "document"
        })
        const find = (what: Driver.Query) =>
          Effect.map(Snapshot.find(tab, query(what)), (all: ReadonlyArray<any>) => {
            const { label, name } = what
            // It takes a name in any case. A test means the one it gives.
            const exact = typeof (name ?? label) === "string"
              ? all.filter(({ subject }) => subject.name.trim() === (name ?? label))
              : all
            const fields = /^(textbox|searchbox|combobox|listbox|checkbox|radio|switch|slider|spinbutton)$/
            return label === undefined ? exact : exact.filter(({ subject }) => fields.test(subject.role ?? ""))
          })
        /** What a program over the old library does itself: it looks until the element is there, and takes its ref. */
        const refOf = (what: Driver.Target): any => {
          if (isFound(what)) return Effect.succeed(what.handle)
          if (isPoint(what)) return Effect.succeed(what)
          const wanted = typeof what === "string" ? { name: what } : what
          const look = (until: number): any =>
            Effect.flatMap(find(wanted), (found: ReadonlyArray<any>) => {
              const [first, second] = found
              if (second !== undefined) {
                return Effect.fail(new Failure("ambiguous", false, `several match ${JSON.stringify(what)}`, found))
              }
              if (first !== undefined) return Effect.succeed(first.ref)
              return Date.now() > until
                ? Effect.fail(new Failure("not found", false, `nothing matches ${JSON.stringify(what)}`, undefined))
                : Effect.delay(look(until), 30)
            })
          return Effect.suspend(() => look(Date.now() + patience))
        }
        const on = (what: Driver.Target, act: (ref: any) => any) => run(Effect.asVoid(Effect.flatMap(refOf(what), act)))
        // It is never ready while a page shows no text, as one with a mere field or a canvas does.
        const ready = Effect.ignore(tab.ready({ timeout: 1000 }))
        const self: Driver.Page = {
          id: tab.id,
          goto: (url) => run(Effect.andThen(acting.goto(url), ready)),
          back: () => run(Effect.andThen(acting.back, ready)),
          reload: () => run(Effect.andThen(acting.reload, ready)),
          close: () => run(tab.close),
          click: (what, { button, count } = {}) =>
            on(what, (ref) =>
              acting.click(ref, {
                ...(button !== undefined && { button }),
                ...(count !== undefined && { clickCount: count })
              })),
          hover: (what) => on(what, acting.hover),
          drag: (from, to) => on(from, (a) => Effect.flatMap(refOf(to), (b: any) => acting.drag(a, b))),
          fill: (field, text, { secret } = {}) =>
            on(field, (into) => acting.type(text, { into, ...(secret === true && { secret }) })),
          type: (text, { secret } = {}) => run(acting.type(text, secret === true ? { secret } : undefined)),
          press: (keys) => run(acting.press(keys)),
          select: (field, ...options) => on(field, (ref) => acting.select(ref, options)),
          scroll: ({ over, x = 0, y = 0 }) =>
            over === undefined
              ? run(acting.scroll({ dx: x, dy: y }))
              : on(over, (at) => acting.scroll({ at, dx: x, dy: y })),
          find: (what) =>
            run(Effect.gen(function*() {
              const found: ReadonlyArray<any> = yield* find(what)
              const { controls } = yield* Snapshot.read(tab, { full: true })
              return found.map(({ box, inViewport, ref, state, subject }): Driver.Found => ({
                role: subject.role ?? "",
                name: subject.name,
                value: controls.find((control: any) => control.ref === ref)?.value,
                checked: state.checked,
                box,
                inView: inViewport,
                handle: ref
              }))
            })),
          waitFor: (what, { gone = false, within = 10_000 } = {}) =>
            run(Effect.map(
              Snapshot.until(tab, { state: "visible", ...query(what) }, gone ? "none" : "some", within),
              ({ met }: any) => met
            )),
          outline: () => run(Effect.map(Snapshot.read(tab, { full: true }), ({ rendered }: any) => rendered)),
          text: () => run(Effect.map(Text.read(tab), ({ text }: any) => text)),
          url: () => run(tab.url),
          title: () => run(tab.title),
          evaluate: (f, arg) =>
            run(Effect.map(tab.read(f, { arg, result: Schema.Any }), ({ value }: any) => value)) as any,
          screenshot: (part) =>
            run(Effect.map(
              part === undefined ? Frame.read(tab) : Frame.zoom(tab, part),
              (shot: any) => ({
                type: shot.image.mediaType,
                data: shot.image.data,
                shownAt: shot.hostTime ?? shot.at
              })
            )),
          raw: tab
        }
        return self
      }
      const first = page(yield* browser.firstPage)
      const self: Driver.Browser = {
        page: first,
        pages: () =>
          run(
            Effect.map(browser.pages, (all: ReadonlyArray<any>) =>
              all.map((one) => one.id === first.id ? first : page(one)))
          ),
        newPage: (url) => run(Effect.map(browser.newPage(url), page)),
        lost: run(browser.disconnected).then(() => {}),
        record: (use) =>
          run(Effect.gen(function*() {
            const tab = yield* browser.newPage()
            yield* Effect.tryPromise({ try: () => use(page(tab)), catch: (error: unknown) => error })
            const plan = yield* Schema.encodeEffect(lib.Walk.Walk)(lib.Walk.fromEvents(yield* tab.recentEvents))
            return JSON.stringify({ plan, from: { step: 0, input: "unsent" } })
          })),
        replay: (on, kept, { address, old = {}, texts = {} } = {}) =>
          run(Effect.gen(function*() {
            const { from, plan } = JSON.parse(kept)
            const isWhole = from.step === 0 && from.input === "unsent"
            yield* lib.Walk.replay(on.raw, yield* Schema.decodeUnknownEffect(lib.Walk.Walk)(plan), {
              inputs: {
                ...Object.fromEntries(Object.entries(texts).map(([field, text]) => [slotOf(field), text])),
                ...(address !== undefined && { address })
              },
              ...(!isWhole && { from: new lib.Walk.Stopped(from) }),
              ...old
            }).pipe(Effect.catchTag("ReplayError", (error: any) => {
              const { input, reason, step } = error
              const why = reason._tag === "BrowserError" ? failureOf(Cause.fail(reason)).reason : stops[reason._tag]
              const failure = new Failure(why ?? "other", input === "unknown", error.message, error)
              failure.left = JSON.stringify({ plan, from: { step, input } })
              return Effect.fail(failure)
            }))
            return on
          })),
        suspended: (use) =>
          run(Effect.scoped(Effect.andThen(
            browser.suspend(),
            Effect.tryPromise({ try: use, catch: (error: unknown) => error })
          ))),
        raw: browser,
        lib: { ...lib, Stream, Context },
        run
      }
      self.lost.catch(() => {})
      return yield* Effect.tryPromise({ try: () => use(self), catch: (error: unknown) => error })
    }))
    return (Effect.runPromiseExit(program) as Promise<any>).then((exit) => {
      if (Exit.isSuccess(exit)) return exit.value
      const error = Cause.squash(exit.cause)
      throw error instanceof Error && !("_tag" in error) ? error : failureOf(exit.cause)
    })
  }
})
