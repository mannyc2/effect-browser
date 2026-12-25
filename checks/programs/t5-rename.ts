import { Effect } from "effect"
import { Browser, Locator, Page } from "effect-browser"

export const rename = Page.click(Locator.role("button", { name: "Rename" })).pipe(
  Effect.andThen(Page.waitFor(Locator.role("heading", { name: "Report 2" }))),
  Browser.onDialog(() => Effect.succeed("Report 2")),
  Effect.timeout("10 seconds")
)
