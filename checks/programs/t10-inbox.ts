import { Effect, Schema } from "effect"
import { Browser, Locator, Page } from "effect-browser"
import { FetchHttpClient } from "effect/http"

export const unread = Effect.gen(function*() {
  yield* Page.goto("https://mail.example")
  yield* Page.waitFor(Locator.role("heading", { name: "Inbox" }))
  return yield* Page.evaluate(
    Schema.Array(Schema.String),
    () => Array.from(document.querySelectorAll<HTMLElement>(".unread .subject"), (subject) => subject.innerText)
  )
}).pipe(Effect.provide(Browser.layerUrl("http://127.0.0.1:9222")), Effect.provide(FetchHttpClient.layer))
