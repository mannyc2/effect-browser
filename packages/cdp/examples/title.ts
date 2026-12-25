/** The title of a page. */
import { Cdp, Page, Runtime } from "@effect-browser/cdp"
import { Effect, Queue } from "effect"

export const title = Effect.fnUntraced(function*(url: string) {
  const loads = yield* Cdp.subscribe(Page.loadEventFired)
  yield* Page.enable()
  yield* Page.navigate({ url })
  yield* Queue.take(loads)
  const { result } = yield* Runtime.evaluate({ expression: "document.title" })
  return String(result.value)
}, Effect.scoped)
