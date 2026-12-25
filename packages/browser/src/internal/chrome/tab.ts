/** One tab of a running Chrome, as a `Page`. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Emulation from "@effect-browser/cdp/Emulation"
import * as Targets from "@effect-browser/cdp/Target"
import type { Protocol } from "devtools-protocol"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as PubSub from "effect/PubSub"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import type * as Take from "effect/Take"
import { Patience } from "../../Page.ts"
import { NotUsable, type Reason } from "../../PageError.ts"
import type { Target } from "../page/actTypes.ts"
import * as Changes from "../page/changes.ts"
import { couldnt } from "../page/couldnt.ts"
import { inWords, isLocator, isPoint, one } from "../page/find.ts"
import { type Dialog, type Events as Told, Id, type PageEvent, type Tab } from "../page/pageTypes.ts"
import * as Performing from "../page/performing.ts"
import * as Time from "../page/time.ts"
import * as Tree from "../page/tree.ts"
import { trusted } from "../page/trusted.ts"
import type { Gate } from "../page/turns.ts"
import * as Document from "./document.ts"
import * as Events from "./events.ts"
import * as Input from "./input.ts"
import * as Pictures from "./pictures.ts"
import { here, named, type Session } from "./session.ts"
import * as Waiting from "./waiting.ts"

/** What Chrome says of a new tab, and what it shares with the others. */
export interface Options {
  readonly browser: Session
  readonly info: Protocol.Target.TargetInfo
  readonly gate: Gate
  readonly last: Document.Last
  readonly answer: (dialog: Dialog) => Effect.Effect<boolean | string>
}
export interface Open {
  readonly page: Tab
  /** What sets the tab up has done so. */
  readonly start: Effect.Effect<void>
  readonly tell: Performing.Tell
  /** Nothing more is told of the tab. */
  readonly end: Effect.Effect<unknown>
}

/** On the session of the tab. */
export const make: (
  options: Options
) => Effect.Effect<Open, never, Cdp.Session | Scope.Scope> = /*#__PURE__*/ Effect.fnUntraced(
  function*({ answer, browser, gate, info, last }) {
    const session = yield* here
    const gone = Effect.flip(session.ended)
    const { openerId, targetId } = info
    const id = Id.make(targetId)
    const events = yield* PubSub.unbounded<Take.Take<PageEvent>>()
    const tell: Performing.Tell = (event) =>
      Effect.flatMap(Time.now, (at) => PubSub.publish(events, [event({ at, page: id })]))
    yield* Events.follow(targetId, tell, (dialog) => document.asking(dialog.kind, answer(dialog)))
    // A tab that another one covers draws nothing and hardly takes input, unless it seems to be in front.
    yield* Cdp.tell(Emulation.setFocusEmulationEnabled({ enabled: true }))
    const document = yield* Document.follow(targetId, info.url, last)
    const { addInitScript, running, send, start } = yield* Waiting.make(targetId)
    const pictures = yield* Pictures.make(document, running)
    const turns = gate.page()
    let lastAct: Changes.Done | undefined

    const aim = Effect.fnUntraced(function*(target: Target | "cursor" | "enter") {
      // What the page names now is in every later outline, unless it has gone.
      if (target === "cursor" || target === "enter") {
        const ref = yield* document.focused
        return Tree.meant(yield* document.read, ref, { isEnter: target === "enter" })
      }
      if (isPoint(target)) {
        const ref = yield* document.at(target)
        if (ref === undefined) return yield* new NotUsable({ target: inWords(target), because: "hidden" })
        return Tree.meant(yield* document.read, ref, { point: target })
      }
      // An element has to be there now. Only a locator can wait for one that is still to come.
      const outlines = isLocator(target) ? document.seen : Stream.fromEffect(document.read)
      const patience = Duration.toMillis(yield* Patience)
      const [outline, { ref }] = yield* one({ outlines, settled: document.settled }, target, patience)
      return Tree.meant(outline, ref, { ref })
    })

    const reading = <A, E extends Reason>(tried: string, effect: Effect.Effect<A, E>) =>
      running.pipe(Effect.andThen(turns.acted), Effect.andThen(effect), Effect.mapError(couldnt(tried)))
    const page: Tab = {
      id,
      opener: openerId === undefined ? undefined : Id.make(openerId),
      hold: gate.hold,
      perform: Performing.make({
        aim,
        tell,
        turns,
        page: () => page,
        ready: running,
        url: Effect.map(document.run("location.href"), trusted<string>),
        urlToLeave: document.address,
        carryOut: Input.make(session, document, tell, () => page),
        did: (done) => {
          lastAct = done
        }
      }),
      outlines: Stream.unwrap(Effect.as(reading("read the page", Effect.void), document.seen)).pipe(
        Stream.mapError((reason) => reason._tag === "PageError" ? reason : couldnt("read the page")(reason))
      ),
      settled: reading("wait until the page has settled", document.settled),
      still: reading("wait until the picture is still", pictures.still),
      evaluate: (expression) => {
        const tried = "run a function in the page"
        // One that threw, or whose answer was lost, may have done something before.
        const runs = Effect.mapError(document.run(expression), couldnt(tried, true))
        return Effect.andThen(reading(tried, Effect.void), runs)
      },
      screenshot: (part, scale) => Effect.mapError(pictures.screenshot(part, scale), couldnt("take a screenshot")),
      screencast: Stream.mapError(pictures.screencast, couldnt("follow the picture")),
      changes: Stream.mapError(Changes.follow(document.seen, () => lastAct), couldnt("follow the changes")),
      events: Stream.fromPubSubTake(events),
      // One that is closed while it waits would leave its opener waiting for ever.
      close: running.pipe(
        Effect.andThen(browser.send(Targets.closeTarget({ targetId }))),
        // Chrome knows of no such tab where it is closed already.
        Effect.catchTag("CommandFailed", (refused) => Effect.raceFirst(gone, Effect.fail(refused))),
        Effect.andThen(gone),
        Effect.mapError(couldnt("close the tab")),
        Effect.asVoid
      ),
      addInitScript: (source) => Effect.mapError(addInitScript(source), couldnt("add an init script")),
      send: (method, ...params) =>
        Effect.mapError(send(named(method)(...params)), couldnt(`send ${method}`, true)),
      on: <K extends keyof Told>(event: K) =>
        Stream.mapError(session.on(Cdp.event<K, Told[K][0]>(event)), couldnt(`follow ${event}`))
    }
    return { page, start, tell, end: PubSub.end(events, Exit.void) }
  }
)
