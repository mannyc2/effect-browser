/** A running Chrome, as a `Browser` with its tabs. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Target from "@effect-browser/cdp/Target"
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as PubSub from "effect/PubSub"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import type * as Take from "effect/Take"
import { BrowserLost } from "../../PageError.ts"
import { couldnt } from "../page/couldnt.ts"
import { during } from "../page/during.ts"
import { ending } from "../page/ending.ts"
import { Browser, type Dialog, type Events, PageEvent, type Tab } from "../page/pageTypes.ts"
import { next } from "../page/streams.ts"
import { makeGate, owning } from "../page/turns.ts"
import type { Answer } from "./events.ts"
import * as Requests from "./requests.ts"
import { here, named } from "./session.ts"
import * as Tabs from "./tab.ts"
import * as Whose from "./whose.ts"

interface Open extends Tabs.Open {
  readonly scope: Scope.Scope
  /** Counts it as the program's. */
  readonly claimed: Effect.Effect<void>
  isSetUp: boolean
}
type OnDialog = (dialog: Dialog) => Effect.Effect<boolean | string>

/** What a dialog gets where nobody answers: OK for an alert and for leaving, Cancel for the others. */
export const usual = ({ kind }: Dialog): boolean => kind === "alert" || kind === "beforeunload"

const making = /*#__PURE__*/ Effect.fnUntraced(function*(isShared: boolean) {
  const browser = yield* here
  const { ended } = yield* Cdp.Session
  const scope = yield* Effect.scope
  const gate = yield* makeGate
  const last = { ref: 0 }
  const { claim, isOwn } = yield* Whose.make
  const onRequest = yield* Requests.make(isShared ? isOwn : undefined)
  const tabs = new Set<Open>()
  const opened = yield* PubSub.unbounded<Take.Take<Tab>>()
  const setups = new Set<(tab: Tab) => Effect.Effect<void, never, Scope.Scope>>()
  const dialogs = new Set<OnDialog>()
  /** The tabs that the program opened, and those that they did. A person or another program may be at the others. */
  const own = new Set<string>()
  const answer: Answer = (dialog, isShown) =>
    Option.match(Array.last(Array.fromIterable(dialogs)), {
      // Whoever sees it in a tab that isn't the program's answers it.
      onNone: () => isShown && !own.has(dialog.page) ? Effect.never : Effect.succeed(usual(dialog)),
      onSome: (answer) => answer(dialog)
    })

  yield* Cdp.forEachTarget(
    Effect.fnUntraced(function*(info: Protocol.Target.TargetInfo) {
      const tab = yield* Tabs.make({ browser, info, gate, last, answer })
      const around = yield* Effect.context<Cdp.Session | Scope.Scope>()
      const claimed = Effect.suspend(() => {
        own.add(info.targetId)
        return isShared ? Effect.provide(claim(info.targetId), around) : Effect.void
      })
      const open: Open = { ...tab, claimed, scope: yield* Effect.scope, isSetUp: false }
      tabs.add(open)
      if (!isShared || Array.some([info.openerId, info.targetId], (id) => own.has(id ?? ""))) yield* claimed
      // This waits first, so the tab is off the list before anybody else hears that it is gone.
      yield* Effect.flip(Cdp.ended).pipe(
        Effect.ensuring(Effect.sync(() => tabs.delete(open))),
        Effect.ensuring(Effect.sync(() => own.delete(info.targetId))),
        Effect.flatMap(({ because }) =>
          because === "closed" || because === "crashed"
            ? tab.tell((on) => PageEvent.cases.Closed.make({ ...on, because }))
            : Effect.void
        ),
        Effect.ensuring(tab.end),
        Effect.forkIn(scope, { startImmediately: true })
      )
      const { id, opener } = tab.page
      const begin = Effect.gen(function*() {
        open.isSetUp = true
        yield* tab.start
        yield* PubSub.publish(opened, [tab.page])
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
  yield* Effect.exit(ended).pipe(
    Effect.ensuring(PubSub.end(opened, Exit.void)),
    Effect.forkIn(scope, { startImmediately: true })
  )

  const newPage = Effect.gen(function*() {
    const watching = yield* PubSub.subscribe(opened)
    const { targetId } = yield* browser.send(Target.createTarget({ url: "about:blank" }))
    // Chrome may tell of the tab before this or after.
    own.add(targetId)
    const told = Array.findFirst(tabs, ({ page }) => page.id === targetId)
    if (Option.isSome(told)) yield* told.value.claimed
    const created = Stream.fromSubscription(watching).pipe(
      Stream.flattenTake,
      Stream.filter(({ id }) => id === targetId)
    )
    return yield* Effect.raceFirst(next(created), browser.ended)
  }).pipe(Effect.scoped, Effect.mapError(couldnt("open a tab")))

  return Browser.of({
    onRequest,
    pages: Effect.sync(() => Array.map(Array.fromIterable(tabs), ({ page }) => page)),
    // Whoever waits can give up, however long Chrome takes. The tab that comes after that is closed.
    newPage: Effect.acquireRelease(
      Effect.forkDetach(newPage, { startImmediately: true }),
      (opening) => ending(Effect.flatMap(Fiber.join(opening), ({ close }) => close))
    ).pipe(Effect.flatMap(Fiber.join)),
    opened: Stream.fromPubSubTake(opened),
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
    on: <K extends keyof Events>(event: K) => {
      const one = Cdp.event<K, Events[K][0]>(event)
      // The rules answer this one, also for a program that has none.
      const told = event === "Fetch.requestPaused" ? browser.on(one) : browser.told(one)
      return Stream.mapError(told, couldnt(`follow ${event}`))
    }
  })
})
/** The Chrome whose session is at hand, and all of its tabs. */
export const make = /*#__PURE__*/ making(false)
/** One that ran already, so a person or another program may be at its other tabs. */
export const join = /*#__PURE__*/ making(true)
