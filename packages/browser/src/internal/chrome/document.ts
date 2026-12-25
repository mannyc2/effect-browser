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
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { ScriptThrew } from "../../PageError.ts"
import type { Arrival, Seen, World } from "../document/documentTypes.ts"
import * as Script from "../document/script.ts"
import { isClosed } from "../page/closed.ts"
import type { Outline, Point } from "../page/outlineTypes.ts"
import type { Dialog } from "../page/pageTypes.ts"
import { next } from "../page/streams.ts"
import * as Tree from "../page/tree.ts"
import { trusted } from "../page/trusted.ts"
import * as Leaving from "./leaving.ts"
import { type Failure, here, type Session } from "./session.ts"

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
  /** Why Chrome shows a page of its own in place of the one that was asked for, if it does. */
  readonly failed: string | undefined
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
  readonly settled: Effect.Effect<void, Failure>
  /**
   * Gives what says, each time that it is asked, whether the tab still shows the document that it shows now. Once the page
   * has asked for another one, the answer waits for that.
   */
  readonly stays: Effect.Effect<Effect.Effect<boolean, Failure>>
  /**
   * Waits until the page has shown what an input did, and if that leads elsewhere, until the new document has begun. Says
   * what became of the input. One that closed the tab came.
   */
  readonly shown: Effect.Effect<Arrival, Failure>
  /** Waits until another document begins. */
  readonly begun: Effect.Effect<void, Failure>
  /**
   * Goes back or loads anew, and waits until the other document has begun, unless only a frame went elsewhere. Says why the
   * tab didn't get there, if so: a page may refuse to be left, and a server may be gone.
   */
  readonly left: (go: Effect.Effect<unknown, Failure>) => Effect.Effect<string | undefined, Failure>
  /** Runs what answers a dialog of the page, which does nothing else meanwhile. */
  readonly asking: <A extends boolean | string>(kind: Dialog["kind"], answer: Effect.Effect<A>) => Effect.Effect<A>
}

/** What is so once a page that was to be left stays, or has come in. */
const stayed = { leaving: undefined, loading: false }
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

const parsed = /*#__PURE__*/ Schema.decodeUnknownEffect(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
/** Runs an expression. What JSON has no word for, as `NaN` or `-0`, comes as a word of its own, and a `BigInt` with an `n`. */
const evaluating = (send: Session["send"]) =>
  Effect.fnUntraced(function*(request: Protocol.Runtime.EvaluateRequest) {
    const { exceptionDetails, result: { unserializableValue: word, value } } = yield* send(
      Runtime.evaluate({ awaitPromise: true, returnByValue: true, userGesture: true, ...request })
    )
    if (exceptionDetails !== undefined) {
      return yield* new ScriptThrew({ message: exceptionDetails.exception?.description ?? exceptionDetails.text })
    }
    if (word === undefined) return trusted<unknown>(value)
    return String.endsWith("n")(word) ? BigInt(String.slice(word, 0, -1)) : Number(word)
  })

/** Follows what a tab asks servers for: whether its content still waits for some of that, and why it couldn't be loaded. */
const requests = /*#__PURE__*/ Effect.gen(function*() {
  const underWay = new Map<string, number>()
  let failure = "net::ERR_FAILED"
  const over = ({ requestId }: { readonly requestId: string }) => Effect.sync(() => underWay.delete(requestId))
  yield* Cdp.listen(
    Network.requestWillBeSent,
    ({ requestId, type = "Other" }) =>
      Effect.map(Clock.currentTimeMillis, (now) => {
        if (awaited.has(type)) underWay.set(requestId, now)
      })
  )
  yield* Cdp.listen(Network.loadingFinished, over)
  yield* Cdp.listen(Network.loadingFailed, (failed) => {
    if (failed.type === "Document") failure = failed.errorText
    return over(failed)
  })
  return {
    waits: Effect.map(
      Clock.currentTimeMillis,
      (now) => Array.some(Array.fromIterable(underWay.values()), (since) => now - since < patience)
    ),
    /** Why the last document that didn't come didn't. */
    failure: () => failure
  }
})

/** Follows the document of a tab. A new tab may answer nothing yet, so this doesn't wait for answers. */
export const follow: (
  targetId: string,
  url: string,
  last: Last
) => Effect.Effect<Document, never, Cdp.Session | Scope.Scope> = /*#__PURE__*/ Effect.fnUntraced(
  function*(targetId, url, last) {
    const { ended, send, tell } = yield* here
    // Another program at this Chrome has its script in the same tab, with refs of its own, and Chrome tells of that one too.
    const session = yield* Cdp.Session
    const worldName = `${Script.name}-${session.id ?? ""}`
    const state = yield* SubscriptionRef.make<State>({
      world: undefined,
      leaving: undefined,
      loading: false,
      departures: 0,
      navigations: 0,
      url,
      asks: false,
      documents: 0,
      failed: undefined,
      changed: 0
    })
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
    const moved = ({ changed }: State) => ({ changed: changed + 1 })
    const navigated = (url: string) => (now: State) => ({
      ...moved(now),
      url,
      leaving: undefined,
      navigations: now.navigations + 1
    })
    /** What Chrome does for a person who presses the browser's stop button: the page that shows stays, as it is. */
    const stop = tell(Page.stopLoading())

    const { failure, waits } = yield* requests
    yield* Cdp.listen(
      Runtime.executionContextCreated,
      ({ context }) =>
        context.name === worldName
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
      ({ frameId, navigationType }) => {
        // Where a page goes back by a button of its own, Chrome says no more than this.
        const back = navigationType === "historyDifferentDocument" ? ++asked : undefined
        return updateFor(frameId, ({ departures, leaving }) => ({
          departures: departures + 1,
          leaving: leaving ?? back
        }))
      }
    )
    yield* Cdp.listen(Page.frameStartedLoading, ({ frameId }) => updateFor(frameId, () => ({ loading: true })))
    yield* Cdp.listen(Page.frameStoppedLoading, ({ frameId }) => updateFor(frameId, () => stayed))
    yield* Cdp.listen(
      Page.frameNavigated,
      ({ frame: { id, unreachableUrl, url, urlFragment = "" } }) =>
        update((now) =>
          id === targetId
            ? {
              ...navigated(`${url}${urlFragment}`)(now),
              documents: now.documents + 1,
              failed: unreachableUrl ? failure() : undefined
            }
            : moved(now)
        )
    )
    yield* Cdp.listen(Page.navigatedWithinDocument, ({ frameId, url }) => updateFor(frameId, navigated(url)))

    yield* Cdp.tell(Page.enable())
    yield* Cdp.tell(Runtime.addBinding({ name: notice, executionContextName: worldName }))
    yield* Cdp.tell(Runtime.enable())
    yield* Cdp.tell(Network.enable())
    const script = { source: Script.source(notice), worldName, runImmediately: true }
    yield* Cdp.tell(Page.addScriptToEvaluateOnNewDocument(script))

    const evaluate = evaluating(send)
    const askFor = (expression: string) =>
      until(({ world }) => world).pipe(
        Effect.flatMap((world) => evaluate({ expression, uniqueContextId: world })),
        Effect.retry({
          while: (error) => error._tag === "CommandFailed" && /context|navigated/i.test(error.message),
          schedule: Schedule.spaced("20 millis")
        }),
        Effect.catchTag("ScriptThrew", Effect.die)
      )
    const ask: Document["ask"] = (method, ...args) =>
      Effect.map(askFor(Script.ask(method, ...args)), trusted<Awaited<ReturnType<World[typeof method]>>>)
    // As a text, since Chrome gives no data that is nested as deep as some pages are.
    const read = Effect.suspend(() => askFor(`JSON.stringify(${Script.ask("read", last.ref)})`)).pipe(
      Effect.flatMap((text) => Effect.orDie(parsed(text))),
      Effect.map((json) => {
        const seen = trusted<Seen>(json)
        last.ref = Math.max(last.ref, seen.last)
        return Tree.make(seen)
      })
    )

    const leaving = Leaving.make({
      asked: Effect.map(evaluate({ expression: "location.href" }), trusted<string>),
      known: until(({ asks, url }) => asks ? undefined : url),
      stop,
      tell
    })

    const settled = Effect.gen(function*() {
      yield* until(({ loading }) => loading ? undefined : true)
      yield* Effect.repeat(waits, { while: (still) => still, schedule: Schedule.spaced("30 millis") })
      yield* ask("quiet", 500)
      const { loading } = yield* SubscriptionRef.get(state)
      return loading || (yield* waits)
    }).pipe(
      Effect.repeat({ while: (again) => again }),
      Effect.timeoutOption("5 seconds"),
      Effect.asVoid
    )

    return {
      ask,
      read,
      settled,
      ...leaving,
      asking: (kind, answer) =>
        Effect.andThen(update(() => ({ asks: true })), answer).pipe(
          // Of a page that isn't let go Chrome says no more, and waiting on would end in stopping what it loads itself.
          Effect.tap((given) => kind === "beforeunload" && given === false ? update(() => stayed) : Effect.void),
          Effect.ensuring(update(() => ({ asks: false })))
        ),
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
        const arrival = yield* ask("painted")
        yield* until(({ leaving }) => leaving === undefined ? true : undefined)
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
        const hasLeft = (yield* until((now) => isOver(now) || (now.loading ? undefined : false))) ||
          // A page that Chrome has kept shows again without loading, and may say so a little later.
          (yield* until((now) => isOver(now) || undefined).pipe(
            Effect.timeoutOrElse({ duration: "1 second", orElse: () => Effect.succeed(false) })
          ))
        return hasLeft ? (yield* SubscriptionRef.get(state)).failed : "net::ERR_ABORTED"
      }, Effect.onInterrupt(() => stop))
    }
  }
)
