import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Console, Effect, Redacted } from "effect"
import { Locator, Outline, Page } from "effect-browser"
import { signIn } from "./programs/02-sign-in.ts"
import { web } from "./web.ts"

const search = Effect.fn("search")(function*(words: string) {
  yield* Page.goto("https://news.example")
  yield* Console.log(Outline.format(yield* Page.outline))
  yield* Page.fill(Locator.label("Search"), words)
  yield* Page.press("Enter")
  yield* Page.waitFor(Locator.role("heading", { name: /results/ }))
  yield* Console.log(Outline.format(yield* Page.outline))
  yield* Console.log(yield* Page.url)
  yield* signIn(Redacted.make("hunter2"))
  yield* Console.log(yield* Page.text)
}, Effect.timeout("30 seconds"))
await Effect.runPromise(
  search("effect").pipe(
    web,
    Effect.timed,
    Effect.tap(([took]) => Console.log(String(took))),
    Effect.provide(Chromium.layer),
    Effect.provide(NodeServices.layer)
  )
)
