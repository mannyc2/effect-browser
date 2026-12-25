import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Effect, FileSystem } from "effect"
import { Locator, Page } from "effect-browser"

export const main = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  yield* Page.resize({ width: 390, height: 844 })
  yield* Page.goto("https://shop.example")
  yield* fs.writeFile("hero.jpg", (yield* Page.screenshotOf(Locator.testId("hero"))).data)
}).pipe(Effect.provide(Chromium.layer), Effect.provide(NodeServices.layer))
