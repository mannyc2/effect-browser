import { Effect, type Redacted } from "effect"
import { Locator, Page } from "effect-browser"

export const signIn = Effect.fn("signIn")(function*(password: Redacted.Redacted<string>) {
  yield* Page.goto("https://shop.example/login")
  yield* Page.fill(Locator.label("Email"), "me@example.com")
  yield* Page.fill(Locator.label("Password"), password)
  yield* Page.click(Locator.role("button", { name: "Sign in" }))
  yield* Page.waitFor(Locator.role("heading", { name: "Your account" }))
}, Effect.timeout("20 seconds"))
