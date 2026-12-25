/** The document that a tab shows: whether it has loaded, what it shows, and our script in it. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Network from "@effect-browser/cdp/Network"
import * as Page from "@effect-browser/cdp/Page"
import * as Runtime from "@effect-browser/cdp/Runtime"
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Schedule from "effect/Schedule"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { ScriptThrew } from "../../PageError.ts"
import type { Arrival, World } from "../document/documentTypes.ts"
import * as Script from "../document/script.ts"
import { isClosed } from "../page/closed.ts"
import type { Outline, Point } from "../page/outlineTypes.ts"
import { next } from "../page/streams.ts"
import * as Tree from "../page/tree.ts"
import { trusted } from "../page/trusted.ts"
import * as Leaving from "./leaving.ts"
import { type Failure, here } from "./session.ts"

interface State {
  /** Where our script runs in the document of the moment, once there is one. */
  readonly world: string | undefined
  /** Which new document the page has asked for that hasn't begun yet, counted from 1. */
  readonly leaving: number | undefined
  /** A new document is on its way, or still coming in. */
  readonly loading: boolean
  /** How often the tab, and not only a frame in it, set out for another document or another place in this one. */
  readonly departures: number
  /** How often it got there. */
  readonly navigations: number
  /** Where Chrome last said it is. */
  readonly url: string
  /** A dialog of the page is being answered. */
  readonly asks: boolean
  /** How many documents have begun here, without the places in one that a page went to. */
  readonly documents: number
  readonly changed: number
}

/** The number of the last element named in the whole browser, so that a ref of one tab means nothing in another. */
export interface Last {
  ref: number
}

export interface Document extends Leaving.Leaving {
  /** Runs an expression as the page's own scripts would, and gives what it comes to. */
  readonly run: (expression: string) => Effect.Effect<unknown, Failure | ScriptThrew>
  /** Calls our own script. Where the document went away meanwhile, it asks the next one. */
  readonly ask: <K extends keyof World>(
    method: K,
    ...args: Parameters<World[K]>
  ) => Effect.Effect<Awaited<ReturnType<World[K]>>, Failure>
  readonly read: Effect.Effect<Outline, Failure>
  /** What it shows, at once and after each change. */
  readonly seen: Stream.Stream<Outline, Failure>
  /** The ref of the innermost element at a point, or of the one with the cursor. */
  readonly at: (point: Point) => Effect.Effect<string | undefined, Failure>
  readonly focused: Effect.Effect<string | undefined, Failure>
  /** Where the page is, as it says itself. */
  readonly place: Effect.Effect<string, Failure | ScriptThrew>
  /** How many servers have sent the tab on to another address so far. Each of them had got a request. */
  readonly redirects: () => number
  readonly settled: Effect.Effect<void, Failure>
  /**
   * Gives what says, each time that it is asked, whether the tab still shows the document that it shows now. Once the page
   * has asked for another one, the answer waits for that.
   */
  readonly stays: Effect.Effect<Effect.Effect<boolean, Failure>>
  /**
   * Waits until the page has shown what an input did, and if that leads elsewhere, until all of the new document has
   * come. Says what became of the input. One that closed the tab came.
   */
  readonly shown: Effect.Effect<Arrival, Failure>
  /** Waits until another document begins. */
  readonly begun: Effect.Effect<void, Failure>
  /**
   * Goes back or loads anew, and waits until the other document has begun, unless only a frame went elsewhere. Says whether
   * the tab left: a page may refuse to be left.
   */
  readonly left: (go: Effect.Effect<unknown, Failure>) => Effect.Effect<boolean, Failure>
  /** Runs what answers a dialog of the page, which does nothing else meanwhile. */
  readonly asking: <A>(answer: Effect.Effect<A>) => Effect.Effect<A>
}

/** The function of the page that our script calls after each change. */
const notice = "effectBrowserChanged"
/** What a page's content may still be waiting for, and for how long at most that keeps it from being settled. */
const awaited = new Set(["Document", "XHR", "Fetch", "Script", "Stylesheet"])
const patience = 2000
/**
 * How long the page has to get to where a link or a script of its own leads. Until then Chrome asks the page that still shows
 * nothing, so a server that never answers would keep it from being read for ever.
 */
const patienceToLeave = "30 seconds"

const moved = ({ changed }: State) => ({ changed: changed + 1 })
const navigated = (url: string) => (now: State) => ({
  ...moved(now),
  url,
  leaving: undefined,
  navigations: now.navigations + 1
})

/** Follows the document of a tab. A new tab may answer nothing yet, so this doesn't wait for answers. */
export const follow: (
  targetId: string,
  url: string,
  last: Last
) => Effect.Effect<Document, never, Cdp.Session | Scope.Scope> = /*#__PURE__*/ Effect.fnUntraced(
  function*(targetId, url, last) {
    const { ended, send, tell } = yield* here
    const state = yield* SubscriptionRef.make<State>({
      world: undefined,
      leaving: undefined,
      loading: false,
      departures: 0,
      navigations: 0,
      url,
      asks: false,
      documents: 0,
      changed: 0
    })
    const underWay = new Map<string, number>()
    let redirects = 0
    let asked = 0

    const update = (change: (now: State) => Partial<State>) =>
      SubscriptionRef.update(state, (now) => ({ ...now, ...change(now) }))
    const updateFor = (frame: string | undefined, change: (now: State) => Partial<State>) =>
      frame === targetId ? update(change) : Effect.void
    const until = <A>(pick: (now: State) => A | undefined) =>
      SubscriptionRef.changes(state).pipe(
        Stream.map(pick),
        Stream.filter(Predicate.isNotUndefined),
        next,
        Effect.raceFirst(ended)
      )
    /** What Chrome does for a person who presses the browser's stop button: the page that shows stays, as it is. */
    const stop = tell(Page.stopLoading())

    yield* Cdp.listen(
      Runtime.executionContextCreated,
      ({ context }) =>
        context.name === Script.name
          ? updateFor(context.auxData?.frameId, (now) => ({ ...moved(now), world: context.uniqueId }))
          : Effect.void
    )
    yield* Cdp.listen(Runtime.executionContextsCleared, () => update(() => ({ world: undefined })))
    yield* Cdp.listen(
      Runtime.bindingCalled,
      ({ name }) => name === notice ? update(moved) : Effect.void
    )
    yield* Cdp.listen(
      Page.frameRequestedNavigation,
      Effect.fnUntraced(function*({ disposition, frameId }) {
        if (disposition !== "currentTab" || frameId !== targetId) return
        const leaving = ++asked
        yield* update(() => ({ leaving, loading: true }))
        yield* until((now) => now.leaving === leaving ? undefined : true).pipe(
          Effect.timeoutOrElse({ duration: patienceToLeave, orElse: () => stop }),
          Effect.ignore
        )
      })
    )
    yield* Cdp.listen(
      Page.frameStartedNavigating,
      ({ frameId }) => updateFor(frameId, ({ departures }) => ({ departures: departures + 1 }))
    )
    yield* Cdp.listen(Page.frameStartedLoading, ({ frameId }) => updateFor(frameId, () => ({ loading: true })))
    yield* Cdp.listen(
      Page.frameStoppedLoading,
      ({ frameId }) => updateFor(frameId, () => ({ leaving: undefined, loading: false }))
    )
    yield* Cdp.listen(
      Page.frameNavigated,
      ({ frame: { id, url, urlFragment = "" } }) =>
        update((now) =>
          id === targetId
            ? { ...navigated(`${url}${urlFragment}`)(now), documents: now.documents + 1 }
            : moved(now)
        )
    )
    yield* Cdp.listen(Page.navigatedWithinDocument, ({ frameId, url }) => updateFor(frameId, navigated(url)))
    yield* Cdp.listen(
      Network.requestWillBeSent,
      ({ frameId, redirectResponse, requestId, type = "Other" }) =>
        Effect.map(Clock.currentTimeMillis, (now) => {
          if (redirectResponse && type === "Document" && frameId === targetId) redirects++
          if (awaited.has(type)) underWay.set(requestId, now)
        })
    )
    const over = ({ requestId }: { readonly requestId: string }) => Effect.sync(() => underWay.delete(requestId))
    yield* Cdp.listen(Network.loadingFinished, over)
    yield* Cdp.listen(Network.loadingFailed, over)

    yield* Cdp.tell(Page.enable())
    yield* Cdp.tell(Runtime.addBinding({ name: notice, executionContextName: Script.name }))
    yield* Cdp.tell(Runtime.enable())
    yield* Cdp.tell(Network.enable())
    const script = { source: Script.source(notice), worldName: Script.name, runImmediately: true }
    yield* Cdp.tell(Page.addScriptToEvaluateOnNewDocument(script))

    const evaluate = Effect.fnUntraced(function*(request: Protocol.Runtime.EvaluateRequest) {
      const { exceptionDetails, result } = yield* send(
        Runtime.evaluate({ awaitPromise: true, returnByValue: true, userGesture: true, ...request })
      )
      if (exceptionDetails === undefined) return trusted<unknown>(result.value)
      return yield* new ScriptThrew({ message: exceptionDetails.exception?.description ?? exceptionDetails.text })
    })
    /** A page on its way elsewhere is asked again in the next document. */
    const between = {
      while: (error: Failure | ScriptThrew) =>
        error._tag === "CommandFailed" && /context|navigated/i.test(error.message),
      schedule: Schedule.spaced("20 millis")
    }
    const place = evaluate({ expression: "location.href" }).pipe(Effect.retry(between), Effect.map(trusted<string>))
    const ask: Document["ask"] = (method, ...args) =>
      until(({ world }) => world).pipe(
        Effect.flatMap((world) => evaluate({ expression: Script.ask(method, ...args), uniqueContextId: world })),
        Effect.retry(between),
        Effect.catchTag("ScriptThrew", Effect.die),
        Effect.map(trusted<Awaited<ReturnType<World[typeof method]>>>)
      )
    const read = Effect.map(Effect.suspend(() => ask("read", last.ref)), (seen) => {
      last.ref = Math.max(last.ref, seen.last)
      return Tree.make(seen)
    })

    const leaving = Leaving.make({
      asked: place,
      known: until(({ asks, url }) => asks ? undefined : url),
      stop,
      tell
    })

    const waitsForRequest = Effect.map(
      Clock.currentTimeMillis,
      (now) => Array.some(Array.fromIterable(underWay.values()), (since) => now - since < patience)
    )
    const settled = Effect.gen(function*() {
      yield* until(({ loading }) => loading ? undefined : true)
      yield* Effect.repeat(waitsForRequest, { while: (waits) => waits, schedule: Schedule.spaced("30 millis") })
      yield* ask("quiet", 500)
      const { loading } = yield* SubscriptionRef.get(state)
      return loading || (yield* waitsForRequest)
    }).pipe(
      Effect.repeat({ while: (again) => again }),
      Effect.timeoutOption("5 seconds"),
      Effect.asVoid
    )

    return {
      ask,
      read,
      place,
      redirects: () => redirects,
      settled,
      ...leaving,
      asking: (answer) =>
        Effect.andThen(update(() => ({ asks: true })), answer).pipe(Effect.ensuring(update(() => ({ asks: false })))),
      stays: Effect.map(SubscriptionRef.get(state), (before) =>
        until((now) => {
          if (now.documents !== before.documents) return false
          return now.leaving && !before.leaving ? undefined : true
        }).pipe(Effect.timeoutOrElse({ duration: "10 seconds", orElse: () => Effect.succeed(false) }))),
      run: (expression) => evaluate({ expression }),
      seen: SubscriptionRef.changes(state).pipe(
        Stream.map(({ changed }) => changed),
        Stream.changes,
        Stream.buffer({ capacity: 1, strategy: "sliding" }),
        Stream.mapEffect(() => read),
        Stream.interruptWhen(ended)
      ),
      at: ({ x, y }) => ask("at", x, y, last.ref),
      focused: Effect.suspend(() => ask("focused", last.ref)),
      shown: Effect.gen(function*() {
        const before = yield* SubscriptionRef.get(state)
        const arrival = yield* ask("painted")
        const { documents } = yield* until((now) => now.leaving === undefined ? now : undefined)
        // A reading right after a click would find a part of the new page, or nothing while a script in its head loads.
        if (documents !== before.documents) yield* ask("parsed")
        return arrival
      }).pipe(
        Effect.timeoutOrElse({ duration: "10 seconds", orElse: () => Effect.succeed<Arrival>("came") }),
        Effect.catchIf(isClosed, () => Effect.succeed<Arrival>("came")),
        // One who gives up while the page is being left stays there. Where it isn't, this would stop what it loads itself.
        Effect.onInterrupt(() =>
          Effect.flatMap(SubscriptionRef.get(state), ({ leaving }) => leaving === undefined ? Effect.void : stop)
        )
      ),
      begun: Effect.flatMap(
        SubscriptionRef.get(state),
        ({ documents }) => Effect.asVoid(until((now) => now.documents > documents ? true : undefined))
      ),
      left: Effect.fnUntraced(function*(go) {
        const before = yield* SubscriptionRef.get(state)
        const isOver = (now: State) => now.navigations > before.navigations || now.departures === before.departures
        yield* go
        const hasLeft = yield* until((now) => isOver(now) || (now.loading ? undefined : false))
        if (hasLeft) return true
        // A page that Chrome has kept shows again without loading, and may say so a little later.
        return yield* until((now) => isOver(now) || undefined).pipe(
          Effect.timeoutOrElse({ duration: "1 second", orElse: () => Effect.succeed(false) })
        )
      }, Effect.onInterrupt(() => stop))
    }
  }
)
