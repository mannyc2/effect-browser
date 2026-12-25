import { Effect } from "effect"
import { Locator, Page } from "effect-browser"

export const order = Page.click(Locator.role("button", { name: "Place order" })).pipe(
  Effect.retry({ times: 3, while: (error) => error.isRetryable })
)
