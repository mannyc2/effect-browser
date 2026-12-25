/** The tab of the moment as one page: what follows it goes on in the next tab. */
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { PageError } from "../../PageError.ts"
import { isGone } from "../page/closed.ts"
import type { Tab } from "../page/pageTypes.ts"

export const following = (tab: SubscriptionRef.SubscriptionRef<Tab>): Tab => {
  const now = <A, E, R>(f: (page: Tab) => Effect.Effect<A, E, R>) => Effect.flatMap(SubscriptionRef.get(tab), f)
  const each = <A, E>(f: (page: Tab) => Stream.Stream<A, E>) => Stream.switchMap(SubscriptionRef.changes(tab), f)
  /** A tab may go, as a window for a sign-in does. Then nothing comes until the model is in the next one. */
  const live = <A>(f: (page: Tab) => Stream.Stream<A, PageError>) =>
    each((page) => Stream.catchIf(f(page), isGone, () => Stream.never))
  return {
    get id() {
      return SubscriptionRef.getUnsafe(tab).id
    },
    get opener() {
      return SubscriptionRef.getUnsafe(tab).opener
    },
    hold: SubscriptionRef.getUnsafe(tab).hold, // the whole browser's, so the same for every tab
    perform: (act) => now((page) => page.perform(act)),
    // Who reads the page once has to hear that it has gone.
    outlines: each((page) => page.outlines),
    settled: now((page) => page.settled),
    still: now((page) => page.still),
    evaluate: (expression) => now((page) => page.evaluate(expression)),
    screenshot: (part, scale) => now((page) => page.screenshot(part, scale)),
    screencast: live((page) => page.screencast),
    changes: live((page) => page.changes),
    events: each((page) => page.events),
    close: now((page) => page.close),
    addInitScript: (source) => now((page) => page.addInitScript(source)),
    send: (method, ...params) => now((page) => page.send(method, ...params)),
    on: (event) => live((page) => page.on(event))
  }
}
