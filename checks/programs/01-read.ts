import { Browserbase } from "@effect-browser/browserbase"
import { Chromium } from "@effect-browser/chromium"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect } from "effect"
import { Outline, Page } from "effect-browser"
import { FetchHttpClient } from "effect/http"

const read = Effect.gen(function*() {
  yield* Page.goto("https://example.com")
  yield* Console.log(Outline.format(yield* Page.outline))
})

export const main = read.pipe(Effect.provide(Chromium.layer), Effect.provide(NodeServices.layer))
export const hosted = read.pipe(Effect.provide(Browserbase.layer), Effect.provide(FetchHttpClient.layer))

NodeRuntime.runMain(main)
