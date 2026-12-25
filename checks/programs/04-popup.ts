import { Effect } from "effect"
import { Locator, Page } from "effect-browser"

export const terms = Effect.gen(function*() {
  const link = Page.click(Locator.role("link", { name: "Terms" }))
  const text = yield* Page.text.pipe(Effect.provide(Page.layerOpenedBy(link)))
  yield* Page.click(Locator.role("button", { name: "Continue" }))
  return text
})
