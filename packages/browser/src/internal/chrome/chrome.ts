/** A running Chrome, as a `Browser` with its tabs. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Target from "@effect-browser/cdp/Target"
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as PubSub from "effect/PubSub"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import { BrowserLost } from "../../PageError.ts"
import { couldnt } from "../page/couldnt.ts"
import { during } from "../page/during.ts"
import { Browser, type Dialog, type Events, PageEvent, type Tab } from "../page/pageTypes.ts"
import { next } from "../page/streams.ts"
import { makeGate, owning } from "../page/turns.ts"
import * as Requests from "./requests.ts"
import { here, named } from "./session.ts"
import * as Tabs from "./tab.ts"

interface Open extends Tabs.Open {
  readonly scope: Scope.Scope
  isSetUp: boolean
}
type OnDialog = (dialog: Dialog) => Effect.Effect<boolean | string>

/** What a dialog gets where nobody answers: OK for an alert and for leaving, Cancel for the others. */
export const usual = ({ kind }: Dialog): boolean => kind === "alert" || kind === "beforeunload"

/** The Chrome whose session is at hand. */
export const make = /*#__PURE__*/ Effect.gen(function*() {
  const browser = yield* here
  const { ended } = yield* Cdp.Session
  const scope = yield* Effect.scope
  const gate = yield* makeGate
  const last = { ref: 0 }
  const onRequest = yield* Requests.make
  const tabs = new Set<Open>()
  const opened = yield* PubSub.unbounded<Tab>()
  const setups = new Set<(tab: Tab) => Effect.Effect<void, never, Scope.Scope>>()
  const dialogs = new Set<OnDialog>()
  const answer: OnDialog = (dialog) =>
    Option.match(Array.last(Array.fromIterable(dialogs)), {
      onNone: () => Effect.succeed(usual(dialog)),
      onSome: (answer) => answer(dialog)
    })

  yield* Cdp.forEachTarget(
    Effect.fnUntraced(function*(info: Protocol.Target.TargetInfo) {
      const tab = yield* Tabs.make({ browser, info, gate, last, answer })
      const open: Open = { ...tab, scope: yield* Effect.scope, isSetUp: false }
      tabs.add(open)
      // This waits first, so the tab is off the list before anybody else hears that it is gone.
      yield* Effect.flip(Cdp.ended).pipe(
        Effect.tap(() => Effect.sync(() => tabs.delete(open))),
        Effect.flatMap(({ because }) =>
          because === "closed" || because === "crashed"
            ? tab.tell((on) => PageEvent.cases.Closed.make({ ...on, because }))
            : Effect.void
        ),
        Effect.forkIn(scope, { startImmediately: true })
      )
      const { id, opener } = tab.page
      const begin = Effect.gen(function*() {
        open.isSetUp = true
        yield* tab.start
        yield* PubSub.publish(opened, tab.page)
        for (const { page, tell } of tabs) {
          if (page.id === opener) yield* tell((on) => PageEvent.cases.OpenedTab.make({ ...on, tab: id }))
        }
      })
      yield* Effect.gen(function*() {
        // A set's loop also comes to what is added meanwhile.
        for (const setup of setups) yield* setup(tab.page).pipe(owning(id))
      }).pipe(
        // Somebody may wait for a tab that ends before it is set up.
        Effect.ensuring(begin)
      )
    }),
    { types: ["page"] }
  )

  const newPage = Effect.gen(function*() {
    const watching = yield* PubSub.subscribe(opened)
    const { targetId } = yield* browser.send(Target.createTarget({ url: "about:blank" }))
    const created = Stream.filter(Stream.fromSubscription(watching), ({ id }) => id === targetId)
    return yield* Effect.raceFirst(next(created), browser.ended)
  }).pipe(Effect.scoped, Effect.mapError(couldnt("open a tab")))

  return Browser.of({
    onRequest,
    pages: Effect.sync(() => Array.map(Array.fromIterable(tabs), ({ page }) => page)),
    newPage: Effect.acquireRelease(newPage, ({ close }) => Effect.ignore(close)),
    opened: Stream.fromPubSub(opened),
    lost: Effect.map(Effect.flip(ended), ({ cause }) => new BrowserLost({ cause })),
    onPage: Effect.fnUntraced(function*(setup) {
      yield* during(setups, setup)
      const open = Array.filter(tabs, ({ isSetUp }) => isSetUp)
      yield* Effect.forEach(open, ({ page, scope }) => Scope.provide(setup(page), scope), {
        concurrency: 1,
        discard: true
      })
    }),
    onDialog: (answer) => during(dialogs, answer),
    send: (method, ...params) =>
      Effect.mapError(browser.send(named(method)(...params)), couldnt(`send ${method} to the browser`)),
    on: <K extends keyof Events>(event: K) =>
      Stream.mapError(browser.on(Cdp.event<K, Events[K][0]>(event)), couldnt(`follow ${event}`))
  })
})
