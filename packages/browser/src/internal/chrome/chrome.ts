/** A running Chrome, as a `Browser` with its tabs. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FiberSet from "effect/FiberSet"
import * as Option from "effect/Option"
import * as PubSub from "effect/PubSub"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import { PageGone } from "../../PageError.ts"
import { couldnt } from "../page/couldnt.ts"
import { during } from "../page/during.ts"
import { Browser, type Dialog, PageEvent, type Tab } from "../page/pageTypes.ts"
import { next } from "../page/streams.ts"
import { makeGate, owning } from "../page/turns.ts"
import { connect } from "./cdp.ts"
import * as Requests from "./requests.ts"
import * as Tabs from "./tab.ts"

interface Open extends Tabs.Open {
  readonly scope: Scope.Closeable
  isSetUp: boolean
}
type OnDialog = (dialog: Dialog) => Effect.Effect<boolean | string>

/** What a dialog gets where nobody answers: OK for an alert and for leaving, Cancel for the others. */
export const usual = ({ kind }: Dialog): boolean => kind === "alert" || kind === "beforeunload"

/** The Chrome behind the socket at hand. */
export const make = /*#__PURE__*/ Effect.gen(function*() {
  const cdp = yield* connect
  const root = cdp.session("")
  const scope = yield* Effect.scope
  const gate = yield* makeGate
  const last = { ref: 0 }
  const onRequest = yield* Requests.make(root)
  const tabs = new Map<string, Open>()
  const opened = yield* PubSub.unbounded<Tab>()
  const setups = new Set<(tab: Tab) => Effect.Effect<void, never, Scope.Scope>>()
  const dialogs = new Set<OnDialog>()
  const answer: OnDialog = (dialog) =>
    Option.match(Array.last(Array.fromIterable(dialogs)), {
      onNone: () => Effect.succeed(usual(dialog)),
      onSome: (answer) => answer(dialog)
    })

  const adopt = Effect.fnUntraced(
    function*({ sessionId, targetInfo, waitingForDebugger }: Protocol.Target.AttachedToTargetEvent) {
      const session = cdp.session(sessionId)
      if (targetInfo.type !== "page") return yield* session.send("Runtime.runIfWaitingForDebugger")
      const own = yield* Scope.fork(scope)
      const tab = yield* Scope.provide(
        Tabs.make({ session, browser: root, info: targetInfo, isHeld: waitingForDebugger, gate, last, answer }),
        own
      )
      const open: Open = { ...tab, scope: own, isSetUp: false }
      tabs.set(sessionId, open)
      const { id, opener } = tab.page
      // A set's loop also comes to what is added meanwhile.
      for (const setup of setups) yield* setup(tab.page).pipe(owning(id), Scope.provide(own))
      open.isSetUp = true
      yield* tab.start
      yield* PubSub.publish(opened, tab.page)
      for (const { page, tell } of tabs.values()) {
        if (page.id === opener) yield* tell((on) => PageEvent.cases.OpenedTab.make({ ...on, tab: id }))
      }
    }
  )
  const adopting = yield* FiberSet.make()
  yield* root.listen("Target.attachedToTarget", (event) => FiberSet.run(adopting, Effect.ignore(adopt(event))))
  yield* root.listen(
    "Target.detachedFromTarget",
    Effect.fnUntraced(function*({ sessionId }) {
      const open = tabs.get(sessionId)
      if (open === undefined) return
      tabs.delete(sessionId)
      yield* open.tell((on) => PageEvent.cases.Closed.make({ ...on, because: "closed" }))
      yield* cdp.session(sessionId).end(new PageGone({ because: "closed" }))
      yield* Effect.forkIn(Scope.close(open.scope, Exit.void), scope)
    })
  )

  const newPage = Effect.gen(function*() {
    const watching = yield* PubSub.subscribe(opened)
    const { targetId } = yield* root.send("Target.createTarget", { url: "about:blank" })
    const created = Stream.filter(Stream.fromSubscription(watching), ({ id }) => id === targetId)
    return yield* Effect.raceFirst(next(created), root.ended)
  }).pipe(Effect.scoped, Effect.mapError(couldnt("open a tab")))

  // Chrome tells of the tabs that are open already before it answers.
  yield* root.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
  yield* Effect.raceFirst(FiberSet.awaitEmpty(adopting), root.ended)

  return Browser.of({
    onRequest,
    pages: Effect.sync(() => Array.map(Array.fromIterable(tabs.values()), ({ page }) => page)),
    newPage: Effect.acquireRelease(newPage, ({ close }) => Effect.ignore(close)),
    opened: Stream.fromPubSub(opened),
    lost: cdp.lost,
    onPage: Effect.fnUntraced(function*(setup) {
      yield* during(setups, setup)
      const open = Array.filter(tabs.values(), ({ isSetUp }) => isSetUp)
      yield* Effect.forEach(open, ({ page, scope }) => Scope.provide(setup(page), scope), {
        concurrency: 1,
        discard: true
      })
    }),
    onDialog: (answer) => during(dialogs, answer),
    send: (method, ...params) =>
      Effect.mapError(root.send(method, ...params), couldnt(`send ${method} to the browser`)),
    on: (event) => Stream.mapError(root.on(event), couldnt(`follow ${event}`))
  })
})
