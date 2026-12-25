import { assert, it } from "@effect/vitest"
import { Effect, Redacted } from "effect"
import { TestBrowser } from "effect-browser"
import { signIn } from "./02-sign-in.ts"

const site = TestBrowser.layer({
  "https://shop.example/login": `<form action="/account">
    <label>Email <input name="email"></label>
    <label>Password <input name="password" type="password"></label>
    <button>Sign in</button>
  </form>`,
  "https://shop.example/account": `<h1>Your account</h1>`
})

it.effect("signs in", () =>
  Effect.gen(function*() {
    yield* signIn(Redacted.make("hunter2"))
    assert.deepStrictEqual(yield* TestBrowser.acts, [
      `go to https://shop.example/login`,
      `fill "Email" with "me@example.com"`,
      `fill "Password" with <redacted>`,
      `click "Sign in"`
    ])
  }).pipe(Effect.provide(site)))
