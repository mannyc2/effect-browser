import { Effect } from "effect"
import { Locator, Page } from "effect-browser"

export const addTodo = Effect.gen(function*() {
  yield* Page.fill(Locator.placeholder("What needs to be done?"), "Buy milk")
  yield* Page.press("Enter")
  yield* Page.waitFor(Locator.role("listitem").pipe(Locator.showing("Buy milk")))
  return (yield* Page.find(Locator.role("listitem"))).length
})
