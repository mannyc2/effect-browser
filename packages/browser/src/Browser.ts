/** The browser behind the pages: its tabs, its end, and what goes for every tab of it. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberSet from "effect/FiberSet"
import { dual } from "effect/Function"
import type * as HttpClient from "effect/http/HttpClient"
import * as HttpServerError from "effect/http/HttpServerError"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as LayerRef from "effect/LayerRef"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import type * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Chrome from "./internal/chrome/chrome.ts"
import * as WebSockets from "./internal/chrome/webSocket.ts"
import { withoutSecrets } from "./internal/page/addresses.ts"
import {
  Browser,
  type Dialog,
  type Events,
  type Follow,
  Page,
  type RequestPattern,
  type Send,
  type Tab
} from "./internal/page/pageTypes.ts"
import * as Requests from "./internal/page/requests.ts"
import { owning } from "./internal/page/turns.ts"
import { BrowserLost, PageError } from "./PageError.ts"

export { Browser } from "./internal/page/pageTypes.ts"
export type { Dialog, RequestPattern } from "./internal/page/pageTypes.ts"
export { BrowserLost } from "./PageError.ts"

// Which browser

/**
 * What a provider implements: a socket that speaks Chrome's protocol. The layer starts the browser, and ends it with its
 * scope. When the browser ends by itself the socket fails, and that failure is the `cause` of the loss.
 */
export type Provider<E = never, R = never> = Layer.Layer<Socket.Socket, E, R>

const isLost = /*#__PURE__*/ Schema.is(BrowserLost)
const asLost = (cause: unknown): BrowserLost => isLost(cause) ? cause : new BrowserLost({ cause })
/** The Chrome whose session is at hand, on this page of it. */
const connected = (
  chrome: typeof Chrome.make,
  first: (browser: Browser["Service"]) => Effect.Effect<Tab, PageError, Scope.Scope>
) =>
  Layer.effectContext(
    Effect.gen(function*() {
      const browser = yield* chrome
      return Context.make(Browser, browser).pipe(Context.add(Page, yield* first(browser)))
    }).pipe(Effect.mapError(asLost))
  )
const failed = ({ cause }: Cdp.SessionEnded) => Layer.effectContext(Effect.fail(new BrowserLost({ cause })))

/** The Chrome that a provider gives, and its first page: `Browser.layer.pipe(Layer.provide(provider))`. */
export const layer: Layer.Layer<Browser | Page, BrowserLost, Socket.Socket> = /*#__PURE__*/ Layer.fresh(
  // Effect shares a layer by reference, so inside a program on one provider, another one would get its browser.
  /*#__PURE__*/ connected(
    Chrome.make,
    ({ newPage, pages }) => Effect.flatMap(pages, ([first]) => first === undefined ? newPage : Effect.succeed(first))
  ).pipe(/*#__PURE__*/ Layer.provide(Cdp.layer), /*#__PURE__*/ Layer.catchTag("SessionEnded", failed))
)

/**
 * A Chrome that runs already, and a new tab in it. Its address is `"http://127.0.0.1:9222"`, or the `ws://` one that it gives
 * there, if it was started with `--remote-debugging-port=9222`, or the `wss://` or `https://` one that a service gives, with its
 * key. `Config.Redacted` keeps that secret. The layer closes its tab, not the browser.
 *
 * A dialog in a tab that the program didn't open is left to the person who sees it there, unless `Browser.onDialog` answers it.
 * `Browser.onRequest` is only for the tabs that the program opened and what opens from there, and for the workers of a site that
 * one of them has been at.
 */
export const layerUrl = (
  url: string | Redacted.Redacted
): Layer.Layer<Browser | Page, BrowserLost, HttpClient.HttpClient> =>
  Layer.fresh( // or the same layer, given again inside a program that is on it, would be that program's tab
    connected(Chrome.join, ({ newPage }) => newPage).pipe(
      Layer.provide(
        String.startsWith(Redacted.isRedacted(url) ? Redacted.value(url) : url, "ws")
          ? Cdp.layerWebSocket(url)
          : Cdp.layerHttp(url)
      ),
      Layer.provide(WebSockets.layer),
      Layer.catchTag("SessionEnded", failed)
    )
  )

const onBrowser = <A, E, R>(f: (browser: Browser["Service"]) => Effect.Effect<A, E, R>) => Effect.flatMap(Browser, f)
const following = <A, E>(f: (browser: Browser["Service"]) => Stream.Stream<A, E>) =>
  Stream.unwrap(Effect.map(Browser, f))

/** The open tabs, oldest first, with one that is still being set up by `onPage`. */
export const pages: Effect.Effect<ReadonlyArray<Tab>, never, Browser> = /*#__PURE__*/ onBrowser(({ pages }) => pages)
/** Each tab opened from now on, by the program or by a site. */
export const opened: Stream.Stream<Tab, never, Browser> = /*#__PURE__*/ following(({ opened }) => opened)
/** Waits until the browser is lost, and says why. */
export const lost: Effect.Effect<BrowserLost, never, Browser> = /*#__PURE__*/ onBrowser(({ lost }) => lost)
/**
 * Runs `effect` until it ends, or until the browser is lost. The loss is then the result, even if `effect` failed first
 * because of it. To go on in a new one: `Browser.untilLost, Effect.provide(layer), Effect.forever`, in this order.
 *
 * Leave it out for a job that has an end, and retry that where the `reason` is `BrowserLost`. With the loss as its
 * result, a job that stopped halfway would look done.
 */
export const untilLost: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A | BrowserLost, E, R | Browser> =
  /*#__PURE__*/ Effect.fn("effect-browser/Browser/untilLost")(function*<A, E, R>(effect: Effect.Effect<A, E, R>) {
    const { lost } = yield* Browser
    if (yield* Effect.raceFirst(Effect.as(lost, true), Effect.succeed(false))) {
      yield* Effect.logWarning(
        "The browser was lost before this began. If this comes again and again, provide the browser inside what repeats."
      )
      return yield* Effect.delay(lost, "1 second")
    }
    return yield* Effect.raceFirst(effect, lost).pipe(
      // What fails because of the loss may fail a moment before the loss is known.
      Effect.catchCause((cause) =>
        Effect.timeoutOrElse(lost, { duration: "50 millis", orElse: () => Effect.failCause(cause) })
      )
    )
  })

/**
 * One browser that the parts of a long program share. Give each part `Effect.provide(browsers.get)`: it gets the browser of
 * the moment, and once that is lost the next `get` opens another. `browsers.refresh` changes to a new one, open before the
 * old one goes, which stays for the parts still in it. So it can't change one with a `--user-data-dir` of your own while a
 * part is still in that: two of them can't share a profile.
 */
export const keep: <I, E, R>(
  browser: Layer.Layer<Browser | I, E, R>
) => Effect.Effect<LayerRef.LayerRef<Browser | I, E>, never, Scope.Scope | R> = /*#__PURE__*/ Effect.fn(
  "effect-browser/Browser/keep"
)(function*<I, E, R>(browser: Layer.Layer<Browser | I, E, R>) {
  const scope = yield* Effect.scope
  let newest: Browser["Service"] | undefined
  const kept: LayerRef.LayerRef<Browser | I, E> = yield* LayerRef.make(
    // A browser of its own, even inside a program that has one by the same layer. That one may be lost for good.
    Layer.tap(Layer.fresh(browser), (services) => {
      const own = newest = Context.get(services, Browser)
      // The loss of one that a newer one has replaced doesn't matter, nor does the end of one that is let go of.
      const another = Effect.suspend(() => own === newest ? kept.invalidate : Effect.void)
      // At once, or whoever hears of the loss and asks for the browser again would still get this one.
      return own.lost.pipe(
        Effect.andThen(Effect.forkIn(another, scope, { startImmediately: true })),
        Effect.forkScoped({ startImmediately: true })
      )
    }),
    { idleTimeToLive: Duration.infinity }
  )
  return kept
})

// While a program runs, in every tab: `program.pipe(Browser.onRequest("*://ads.example/*", Browser.block))`

/** A service together with the scope at hand, for an effect that runs in place of one of the program's. */
const here = <I, S>(key: Context.Key<I, S>, service: S) =>
  Effect.map(Effect.scope, (scope) => Context.make(key, service).pipe(Context.add(Scope.Scope, scope)))
const isPageError = /*#__PURE__*/ Schema.is(PageError)
const isGone = <E>(cause: Cause.Cause<E>) => {
  const error = Cause.squash(cause)
  return isPageError(error) && error.reason._tag === "PageGone"
}

/**
 * Runs `setup` on every open tab, and on each new one before its first script. For init scripts, a viewport, a limit on
 * tabs. If it fails, so does the program, unless the tab is gone.
 */
export const onPage: {
  <E1, R1>(
    setup: Effect.Effect<unknown, E1, R1>
  ): <A, E, R>(
    program: Effect.Effect<A, E, R>
  ) => Effect.Effect<A, E | E1, R | Browser | Exclude<R1, Page | Scope.Scope>>
  <A, E, R, E1, R1>(
    program: Effect.Effect<A, E, R>,
    setup: Effect.Effect<unknown, E1, R1>
  ): Effect.Effect<A, E | E1, R | Browser | Exclude<R1, Page | Scope.Scope>>
} = /*#__PURE__*/ dual(
  2,
  <A, E, R, E1, R1>(program: Effect.Effect<A, E, R>, setup: Effect.Effect<unknown, E1, R1>) =>
    Effect.scoped(Effect.gen(function*() {
      const browser = yield* Browser
      const programs = yield* Effect.scope
      const setups = yield* FiberSet.make<void, E1>()
      const run = yield* FiberSet.runtime(setups)<Exclude<R1, Page | Scope.Scope>>()
      yield* browser.onPage(Effect.fnUntraced(function*(tab) {
        // What it opens in a tab closes with the program, or with the tab.
        const own = yield* Scope.fork(programs)
        yield* Effect.addFinalizer((exit) => Scope.close(own, exit))
        const at = yield* Scope.provide(here(Page, tab), own)
        yield* Fiber.await(run(setup.pipe(
          Effect.provideContext(at),
          owning(tab.id),
          Effect.catchCauseIf(isGone, () => Effect.void),
          Effect.asVoid
        )))
      }))
      return yield* Effect.raceFirst(program, Effect.andThen(FiberSet.join(setups), Effect.never))
    }))
)

type Response = HttpServerResponse.HttpServerResponse
type OwnRequest = HttpServerRequest.HttpServerRequest | Scope.Scope
/** A response, an effect that gives one, or a function of the request: what `HttpRouter.add` takes. */
export type Answer<E = never, R = never> =
  | Response
  | Effect.Effect<Response, E, R>
  | ((request: HttpServerRequest.HttpServerRequest) => Effect.Effect<Response, E, R>)

const isNoRoute = (cause: Cause.Cause<unknown>) => {
  const error = Cause.squash(cause)
  return HttpServerError.isHttpServerError(error) && error.reason._tag === "RouteNotFound"
}
/**
 * Answers requests of the pages in place of the network. `Browser.pass` lets a request go on to the network, and a route
 * that an `HttpRouter` doesn't have does so too. Any other failure blocks it, and so does the end of the program where there is
 * no answer yet. Only the requests that match wait for an answer. If several rules match, the innermost answers first, and
 * `pass` asks the next. Both are given as they are: with a header added, they are empty answers like any other.
 *
 * A rule mustn't read the page or act on it, as that may be waiting for what the rule decides. An answer is given whole, so a
 * stream has to end. Chrome doesn't ask about WebSockets, whatever the pattern.
 *
 * It is asked about what the tabs, frames and workers that are open already send from now on, too. Where the browser can't
 * hold requests back, this fails before the program begins.
 *
 * Before some requests to another site, a browser asks that site with an `OPTIONS` whether it allows them, and the rule is
 * asked about that as well. A response to it means yes, and a page may read what a rule answers for another site, unless the
 * response has an `access-control-allow-origin` of its own. Chrome doesn't tell what is in a picked file, so to read a body
 * with one in it fails.
 */
export const onRequest: {
  <E1 = never, R1 = never>(
    which: RequestPattern,
    answer: Answer<E1, R1>
  ): <A, E, R>(
    program: Effect.Effect<A, E, R>
  ) => Effect.Effect<A, E | PageError, R | Browser | Exclude<R1, OwnRequest>>
  <A, E, R, E1 = never, R1 = never>(
    program: Effect.Effect<A, E, R>,
    which: RequestPattern,
    answer: Answer<E1, R1>
  ): Effect.Effect<A, E | PageError, R | Browser | Exclude<R1, OwnRequest>>
} = /*#__PURE__*/ dual(3, <A, E, R, E1, R1>(
  program: Effect.Effect<A, E, R>,
  which: RequestPattern,
  answer: Answer<E1, R1>
) => {
  const answerTo = (request: HttpServerRequest.HttpServerRequest): Effect.Effect<Response, E1, R1> => {
    if (HttpServerResponse.isHttpServerResponse(answer)) return Effect.succeed(answer)
    return Predicate.isFunction(answer) ? answer(request) : answer
  }
  return Effect.scoped(Effect.gen(function*() {
    const browser = yield* Browser
    const run = yield* FiberSet.makeRuntime<Exclude<R1, OwnRequest>, Response, E1>()
    yield* browser.onRequest(
      which,
      Effect.fnUntraced(function*(request) {
        const at = yield* here(HttpServerRequest.HttpServerRequest, request)
        const given = yield* Fiber.await(run(Effect.provideContext(Effect.suspend(() => answerTo(request)), at)))
        return yield* Exit.match(given, {
          onSuccess: Effect.succeed,
          onFailure: (cause) => {
            if (isNoRoute(cause)) return pass
            // The program is over, so nobody decides any more.
            if (Cause.hasInterruptsOnly(cause)) return block
            const why = `Blocked ${request.method} ${withoutSecrets(request.url)}, as its rule failed.`
            return Effect.andThen(Effect.logWarning(why, cause), block)
          }
        })
      })
    )
    return yield* program
  }))
})
/** Lets a request go on to the network. */
export const pass: Effect.Effect<Response> = /*#__PURE__*/ Effect.succeed(Requests.pass)
/** Fails a request in the page. */
export const block: Effect.Effect<Response> = /*#__PURE__*/ Effect.succeed(Requests.block)

/**
 * Answers dialogs: `true` for OK, `false` for Cancel, or the text for a prompt, which keeps the one it came with for `true`.
 * Without it, OK for an alert and for leaving, Cancel for the others. If a person or another program answers first, the
 * handler is interrupted.
 */
export const onDialog: {
  <R1 = never>(
    answer: (dialog: Dialog) => Effect.Effect<boolean | string, never, R1>
  ): <A, E, R>(program: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R | R1 | Browser>
  <A, E, R, R1 = never>(
    program: Effect.Effect<A, E, R>,
    answer: (dialog: Dialog) => Effect.Effect<boolean | string, never, R1>
  ): Effect.Effect<A, E, R | R1 | Browser>
} = /*#__PURE__*/ dual(2, <A, E, R, R1>(
  program: Effect.Effect<A, E, R>,
  answer: (dialog: Dialog) => Effect.Effect<boolean | string, never, R1>
) =>
  Effect.scoped(Effect.gen(function*() {
    const browser = yield* Browser
    const run = yield* FiberSet.makeRuntime<R1, boolean | string>()
    yield* browser.onDialog((dialog) =>
      Effect.acquireUseRelease(
        Effect.sync(() => run(Effect.suspend(() => answer(dialog)))),
        (answering) =>
          Effect.map(
            Fiber.await(answering),
            (given) => Option.getOrElse(Exit.getSuccess(given), () => Chrome.usual(dialog))
          ),
        Fiber.interrupt
      )
    )
    return yield* program
  })))

// Chrome's own protocol

/** Sends a command of Chrome's protocol to the browser itself. */
export const send: Send<PageError, Browser> = (method, ...params) =>
  onBrowser((browser) => browser.send(method, ...params))
/** Events of Chrome's protocol from the browser itself. */
export const on: Follow<PageError, Browser> = <K extends keyof Events>(event: K) =>
  following((browser) => browser.on(event))
