/** Follows every tab of a running Chrome, and loads again those that crash. */
import { Cdp, Page } from "@effect-browser/cdp"
import { Effect, Stream } from "effect"

export const followTabs = Effect.fnUntraced(function*<E, R>(say: (what: string) => Effect.Effect<void, E, R>) {
  const browser = yield* Cdp.Session
  const outside = yield* Effect.scope
  yield* Cdp.forEachTarget((tab) =>
    Effect.gen(function*() {
      if (tab.type !== "page") return
      yield* say(`${tab.targetId} is here`)
      const visits = yield* Cdp.subscribe(Page.frameNavigated)
      yield* Page.enable()
      yield* Effect.forkScoped(
        Stream.runForEach(Stream.fromQueue(visits), ({ frame }) =>
          frame.parentId === undefined ? say(`${tab.targetId} went to ${frame.url}`) : Effect.void)
      )
      // A new tab had no address yet. A session that begins now tells of the one it has.
      const reload = Cdp.onTarget(
        tab.targetId,
        Effect.flatMap(Cdp.Session, ({ target }) =>
          Page.navigate({ url: target?.url ?? tab.url }))
      ).pipe(Effect.provideService(Cdp.Session, browser))
      // The tab's own scope closes with its session, so what comes after belongs outside.
      yield* Effect.forkIn(
        Effect.catchTag(Cdp.ended, "SessionEnded", ({ because }) =>
          Effect.andThen(say(`${tab.targetId} ${because}`), because === "crashed" ? reload : Effect.void)),
        outside
      )
    })
  )
})
