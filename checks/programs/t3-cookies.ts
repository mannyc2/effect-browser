import { Effect } from "effect"
import { Browser, Locator, Page } from "effect-browser"

export const signedIn = Effect.gen(function*() {
  yield* Page.check(Locator.label("Remember me"))
  yield* Page.click(Locator.role("button", { name: "Log in" }))
  yield* Page.waitForGone(Locator.text("Signing in…"))
  const { cookies } = yield* Browser.send("Storage.getCookies")
  return cookies.map((cookie) => cookie.name)
})
