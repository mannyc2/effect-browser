/** Walk: a task recorded once and done again, on a page that may have changed. */
import { assert, describe, it } from "@effect/vitest"
import * as Act from "effect-browser/Act"
import type * as Browser from "effect-browser/Browser"
import * as BrowserTools from "effect-browser/BrowserTools"
import * as Locator from "effect-browser/Locator"
import * as Page from "effect-browser/Page"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Walk from "effect-browser/Walk"
import * as Chat from "effect/ai/Chat"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { play, ref } from "./model.ts"

const button = (name: string) => Locator.role("button", { name })
const row = (name: string) => `<tr><td>${name}</td><td><button>Remove</button></td></tr>`
const team = (...names: ReadonlyArray<string>) => ({
  "https://team.example": `<table>${Array.join(Array.map(names, row), "")}</table>`
})
/** Goes to a page and records what is done there, then gives the acts of a replay on a page that may be another. */
const again = <E>(
  before: Readonly<Record<string, string>>,
  program: Effect.Effect<unknown, E, Page.Page | Browser.Browser>,
  after: Readonly<Record<string, string>> = before,
  replay: (walk: Walk.Walk) => Effect.Effect<unknown, Walk.WalkStopped, Page.Page | Browser.Browser> = Walk.replay
) =>
  Effect.gen(function*() {
    const [, walk] = yield* Walk.record(program).pipe(Effect.provide(TestBrowser.layer(before)))
    return yield* replay(walk).pipe(
      Effect.match({ onFailure: ({ message }) => message, onSuccess: () => "done" }),
      Effect.zipWith(TestBrowser.acts, (end, acts) => [...acts, end]),
      Effect.provide(TestBrowser.layer(after))
    )
  })

const signIn = {
  "https://a.example": `<form action="/home"><label>Email <input name="e"></label>
    <label>Password <input type="password"></label><label><input type="checkbox"> Stay</label><button>Sign in</button></form>`,
  "https://a.example/home": `<title>Home</title><h1>Hello</h1>`
}
const signingIn = Effect.gen(function*() {
  yield* Page.goto("https://a.example")
  yield* Page.fill(Locator.label("Email"), "ada@a.example")
  yield* Page.fill(Locator.label("Password"), "hunter2")
  yield* Page.check(Locator.label("Stay"))
  yield* Page.click(button("Sign in"))
  return yield* Page.title
})
const Kept = /*#__PURE__*/ Schema.fromJsonString(Walk.Walk)
const encode = /*#__PURE__*/ Schema.encodeEffect(Kept)
const decode = /*#__PURE__*/ Schema.decodeEffect(Kept)

describe("a walk", () => {
  it.effect("does the same again, with other texts where some are given", () =>
    Effect.gen(function*() {
      const [title, walk] = yield* Walk.record(signingIn).pipe(Effect.provide(TestBrowser.layer(signIn)))
      assert.strictEqual(title, "Home")
      yield* Effect.gen(function*() {
        yield* Walk.replay(walk, { Email: "bob@a.example" })
        assert.strictEqual(yield* Page.title, "Home")
        assert.deepStrictEqual(yield* TestBrowser.acts, [
          "go to https://a.example",
          `fill "Email" with "bob@a.example"`,
          `fill "Password" with <redacted>`,
          `click "Stay"`,
          `click "Sign in"`
        ])
      }).pipe(Effect.provide(TestBrowser.layer(signIn)))
    }))

  it.effect("does what a model did, without the model", () =>
    Effect.gen(function*() {
      const steps = [
        { tool: "goto", params: () => ({ url: "https://a.example" }) },
        { tool: "fill", params: (last: string) => ({ field: ref(last, /textbox "Email"/), text: "ada@a.example" }) },
        { tool: "press", params: () => ({ keys: "Enter" }) }
      ]
      const agent = Effect.gen(function*() {
        const chat = yield* Chat.empty
        yield* Stream.runDrain(chat.streamText({ prompt: "Sign in.", toolkit: BrowserTools.toolkit, maxSteps: 9 }))
      }).pipe(Effect.provide(Layer.merge(BrowserTools.layer, play(steps, "Done.", () => {}))))
      const all = ["go to https://a.example", `fill "Email" with "ada@a.example"`, "press Enter", "done"]
      assert.deepStrictEqual(yield* again(signIn, agent), all)
    }))

  it.effect("is kept without its secrets, and asks for them before it does anything", () =>
    Effect.gen(function*() {
      const [, walk] = yield* Walk.record(signingIn).pipe(Effect.provide(TestBrowser.layer(signIn)))
      const json = yield* encode(walk)
      assert.notInclude(json, "hunter2")
      const kept = yield* decode(json)
      yield* Effect.gen(function*() {
        const missing = yield* Effect.flip(Walk.replay(kept))
        assert.include(missing.message, "The walk stopped with 5 to go.")
        assert.include(missing.message, `Give \`replay\` a text for "Password".`)
        const misspelt = yield* Effect.flip(Walk.replay(kept, { Pasword: "hunter2" }))
        assert.include(misspelt.message, `Couldn't write in "Pasword": the walk writes in "Email", "Password".`)
        assert.deepStrictEqual(yield* TestBrowser.acts, [])
        yield* Walk.replay(kept, { Password: Redacted.make("hunter2") })
        assert.strictEqual(yield* Page.title, "Home")
      }).pipe(Effect.provide(TestBrowser.layer(signIn)))
    }))

  it.effect("finds the same element among others like it, and never takes another for it", () =>
    Effect.gen(function*() {
      const removeAda = Effect.andThen(
        Page.goto("https://team.example"),
        Page.click(button("Remove").pipe(Locator.inside(Locator.role("row").pipe(Locator.showing("Ada")))))
      )
      const moved = yield* again(team("Ada", "Bob"), removeAda, team("Eve", "Bob", "Ada"))
      assert.deepStrictEqual(moved, ["go to https://team.example", `click "Remove"`, "done"])
      const [, left] = yield* again(team("Ada", "Bob"), removeAda, team("Bob"))
      assert.include(left, `Couldn't click button "Remove" in row "Ada Remove": nothing matches`)
      const [, twice] = yield* again(team("Ada", "Bob"), removeAda, team("Ada", "Ada"))
      assert.include(twice, "several elements match")
      const loose = yield* again(
        team("Ada 1", "Bob 2"),
        Effect.andThen(
          Page.goto("https://team.example"),
          Page.click(button("Remove").pipe(Locator.inside(Locator.role("row").pipe(Locator.showing("Ada")))))
        ),
        team("Ada 3", "Bob 4"),
        (walk) =>
          Effect.provideService(
            Walk.replay(walk),
            Walk.Likeness,
            (was, now) => was.name === now.name && String.slice(was.within, 0, 8) === String.slice(now.within, 0, 8)
          )
      )
      assert.deepStrictEqual(loose, ["go to https://team.example", `click "Remove"`, "done"])
    }))

  it.effect("leaves a box that is so already, and holds the keys that were held", () =>
    Effect.gen(function*() {
      const box = (state: string) => ({ "https://a.example": `<label><input type="checkbox" ${state}> News</label>` })
      const tick = Effect.andThen(Page.goto("https://a.example"), Page.check(Locator.label("News")))
      assert.deepStrictEqual(yield* again(box(""), tick), ["go to https://a.example", `click "News"`, "done"])
      assert.deepStrictEqual(yield* again(box(""), tick, box("checked")), ["go to https://a.example", "done"])
      const held = Effect.andThen(
        Page.goto("https://a.example"),
        Page.click(Locator.label("News")).pipe(Page.holding("Control+Shift"))
      )
      assert.deepStrictEqual(yield* again(box(""), held), [
        "go to https://a.example",
        `click "News" holding Control+Shift`,
        "done"
      ])
    }))

  it.effect("stops where the cursor, the site or a field for a secret isn't what it was", () =>
    Effect.gen(function*() {
      const fields = (type = "password") => ({
        "https://a.example": `<label>Name <input></label><label>Pin <input type="${type}"></label>`
      })
      const typing = Effect.gen(function*() {
        yield* Page.goto("https://a.example")
        yield* Page.evaluate(Schema.Void, () => document.querySelector("input")?.focus())
        yield* Page.type("x")
      })
      const [, cursor] = yield* again(fields(), typing)
      assert.include(cursor, `it was for textbox "Name" at https://a.example/, and would be for the page at`)
      const pin = Effect.andThen(Page.goto("https://a.example"), Page.fill(Locator.label("Pin"), "1234"))
      const [, secret] = yield* again(fields(), pin, fields("text"))
      assert.include(secret, "nothing matches")
      const go = Page.click(Locator.role("link", { name: "Go" }))
      const link = (to: string) => ({
        "https://a.example": `<a href="${to}">Go</a>`,
        "https://a.example/b": `<a href="/c">Go</a>`,
        "https://b.example/b": `<a href="/c">Go</a>`,
        "https://a.example/c": "",
        "https://b.example/c": ""
      })
      const twice = Effect.all([Page.goto("https://a.example"), go, go], { concurrency: 1 })
      assert.strictEqual(Array.lastNonEmpty(Array.appendAll(["never"], yield* again(link("/b"), twice))), "done")
      const [, , site] = yield* again(link("/b"), twice, link("https://b.example/b"))
      assert.include(site, "at https://a.example/b, and would be for link \"Go\"")
    }))

  it.effect("goes on in the tab that a link opens, and comes back", () =>
    Effect.gen(function*() {
      const open = Page.click(Locator.role("link", { name: "Terms" }))
      const agreeing = Effect.gen(function*() {
        yield* Page.goto("https://a.example")
        yield* Page.click(button("Agree")).pipe(Effect.provide(Page.layerOpenedBy(open)))
        yield* Page.click(button("Go on"))
      })
      const site = {
        "https://a.example": `<a href="/terms" target="_blank">Terms</a><button>Go on</button>`,
        "https://a.example/terms": `<button>Agree</button>`
      }
      const all = ["go to https://a.example", `click "Terms"`, `click "Agree"`, `click "Go on"`]
      assert.deepStrictEqual(yield* again(site, agreeing), [...all, "done"])
      const inPlace = { ...site, "https://a.example": `<a href="/terms">Terms</a><button>Go on</button>` }
      const [, , alone] = yield* again(site, agreeing, inPlace, (walk) =>
        Effect.provideService(Walk.replay(walk), Page.Patience, 0))
      assert.include(alone, `Couldn't click "Agree": nothing matches the tab that opened then.`)
    }))

  it.effect("does each act in the tab that its own act opened, though others opened before it or beside it", () =>
    Effect.gen(function*() {
      const link = (name: string) => Page.click(Locator.role("link", { name }))
      const site = {
        "https://shop.example": `<a href="/lamp" target="_blank">Lamp</a> <a href="/desk" target="_blank">Desk</a>`,
        "https://shop.example/lamp": `<title>Lamp</title><button>Add</button>`,
        "https://shop.example/desk": `<title>Desk</title><button>Add</button>`
      }
      /** Looks at the lamp, and buys the desk. */
      const buying = Effect.gen(function*() {
        yield* Page.goto("https://shop.example")
        yield* link("Lamp")
        yield* Page.click(button("Add")).pipe(Effect.provide(Page.layerOpenedBy(link("Desk"))))
      })
      const [, walk] = yield* Walk.record(buying).pipe(Effect.provide(TestBrowser.layer(site)))
      assert.deepStrictEqual(Array.map(walk, ({ opens, tab }) => [tab, opens]), [[0, undefined], [0, [1]], [0, [2]], [
        2,
        undefined
      ]])
      const added: Array<string> = []
      const noting = Act.transform((perform, act) =>
        act._tag === "Click" && act.element.name === "Add"
          ? Effect.andThen(Effect.map(Page.title, (title) => added.push(title)), perform)
          : perform
      )
      yield* Walk.replay(walk).pipe(noting, Effect.provide(TestBrowser.layer(site)))
      assert.deepStrictEqual(added, ["Desk"])

      // Another part of the program opens a window of its own just then.
      const besides = Effect.gen(function*() {
        const other = Page.goto("https://shop.example").pipe(
          Effect.andThen(link("Lamp")),
          Effect.provide(Page.layer)
        )
        const crowding = Act.transform((perform, act) =>
          act._tag === "Click" && act.element.name === "Desk" ? Effect.andThen(Effect.orDie(other), perform) : perform
        )
        yield* Walk.replay(walk).pipe(crowding, noting)
      })
      yield* besides.pipe(Effect.provide(TestBrowser.layer(site)))
      assert.deepStrictEqual(added, ["Desk", "Desk"])

      // An advert that opens by the same press: nothing tells which is meant.
      const advert = Act.transform((perform, act) =>
        act._tag === "Click" && act.element.name === "Desk" ? Effect.andThen(link("Lamp"), perform) : perform
      )
      const stopped = yield* Walk.replay(walk).pipe(
        advert,
        noting,
        Effect.flip,
        Effect.provide(TestBrowser.layer(site))
      )
      assert.include(stopped.message, "2 tabs opened before it, and 1 when it was recorded.")
      assert.deepStrictEqual([stopped.left.length, added.length], [1, 2])
    }))

  it.effect("stops where its last act leads to another site", () =>
    Effect.gen(function*() {
      const pay = Effect.andThen(Page.goto("https://a.example"), Page.click(Locator.role("link", { name: "Pay" })))
      const site = (to: string) => ({ "https://a.example": `<a href="${to}">Pay</a>`, [to]: "<title>Pay</title>" })
      const walked = ["go to https://a.example", `click "Pay"`]
      const [here, there] = ["https://pay.example/1", "https://pay.example/2"]
      assert.deepStrictEqual(yield* again(site(here), pay, site(there)), [...walked, "done"])
      const [, , other] = yield* again(site(here), pay, site("https://other.example/1"))
      const why = `it led to https://other.example/1, and to https://pay.example/1 when it was recorded.`
      assert.strictEqual(other, `The walk stopped with 0 to go. Couldn't go on after click "Pay": ${why}`)
    }))

  it.effect("goes on from where it stopped, in the tab where that was", () =>
    Effect.gen(function*() {
      const link = (name: string) => Page.click(Locator.role("link", { name }))
      const site = {
        "https://a.example": `<a href="/terms" target="_blank">Terms</a>`,
        "https://a.example/terms": `<label>Name <input></label><a href="/agreed">Agree</a>`,
        "https://a.example/agreed": "<title>Agreed</title>"
      }
      const agreeing = Effect.gen(function*() {
        yield* Page.goto("https://a.example")
        yield* Page.fill(Locator.label("Name"), "Ada").pipe(
          Effect.andThen(link("Agree")),
          Effect.provide(Page.layerOpenedBy(link("Terms")))
        )
      })
      const [, walk] = yield* Walk.record(agreeing).pipe(Effect.provide(TestBrowser.layer(site)))
      yield* Effect.gen(function*() {
        const isRefusing = Act.guard((act) => Effect.succeed(act._tag !== "Fill"))
        const { left, page, reason } = yield* Effect.flip(isRefusing(Walk.replay(walk)))
        assert.deepStrictEqual([left.length, reason.reachedPage], [2, false])
        const title = yield* Effect.andThen(Walk.replay(left), Page.title).pipe(Effect.provide(Page.layerId(page)))
        assert.strictEqual(title, "Agreed")
        // What is done isn't left, though the page then never gets ready.
        const never = Effect.asVoid(Effect.provideService(Page.click(button("None")), Page.Patience, 0))
        const stopped = yield* Walk.replay(walk).pipe(Effect.provideService(Page.Ready, never), Effect.flip)
        assert.deepStrictEqual(stopped.left, Array.drop(walk, 1))
      }).pipe(Effect.provide(TestBrowser.layer(site)))
    }))
})
