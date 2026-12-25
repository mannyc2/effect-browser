/** Walk: a task recorded once and done again, on a page that may have changed. */
import { assert, describe, it } from "@effect/vitest"
import * as Act from "effect-browser/Act"
import * as Browser from "effect-browser/Browser"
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

/** Clicks the first button of this name, whatever it is in. */
const clickFirst = (name: string) =>
  Effect.flatMap(Page.find(button(name)), ([first]) => first === undefined ? Effect.void : Page.click(first))
const link = (name: string) => Page.click(Locator.role("link", { name }))
const isDone = (acts: ReadonlyArray<string>) => assert.strictEqual(Array.takeRight(acts, 1)[0], "done")

describe("what a walk takes for the same", () => {
  it.effect("is under the same heading, but for that of the page", () =>
    Effect.gen(function*() {
      const shop = (title: string, ...names: ReadonlyArray<string>) => ({
        "https://shop.example": `<h1>${title}</h1><div>${
          Array.join(Array.map(names, (name) => `<div><h2>${name}</h2><p>Fine</p><button>Add</button></div>`), "")
        }</div><button>Pay</button>`
      })
      const adding = Effect.all([Page.goto("https://shop.example"), clickFirst("Add"), clickFirst("Pay")], {
        concurrency: 1
      })
      const [, other] = yield* again(shop("Today", "Tea", "Coffee"), adding, shop("Today", "Coffee"))
      assert.include(other, `Couldn't click button "Add" in section "Tea": nothing matches`)
      isDone(yield* again(shop("Today", "Tea", "Coffee"), adding, shop("Tomorrow", "Milk", "Tea", "Coffee")))
      // The same where the headings are beside the buttons.
      const flat = (...names: ReadonlyArray<string>) => ({
        "https://shop.example": Array.join(Array.map(names, (name) => `<h3>${name}</h3><button>Add</button>`), "")
      })
      const addingFlat = Effect.andThen(Page.goto("https://shop.example"), clickFirst("Add"))
      const [, beside] = yield* again(flat("Tea", "Coffee"), addingFlat, flat("Coffee"))
      assert.include(beside, `button "Add" in section "Tea": nothing matches`)
      isDone(yield* again(flat("Tea", "Coffee"), addingFlat, flat("Coffee", "Tea")))
    }))

  it.effect("is the same in what is cut, too", () =>
    Effect.gen(function*() {
      const long = "Somebody with a long name, who lives in Bergen:"
      const remove = Effect.andThen(Page.goto("https://team.example"), clickFirst("Remove"))
      const [, other] = yield* again(team(`${long} Ada`, `${long} Bob`), remove, team(`${long} Bob`))
      assert.include(other, "nothing matches")
      isDone(yield* again(team(`${long} Ada`), remove, team(`${long} Bob`, `${long} Ada`)))
    }))

  it.effect("is in a form without a name, whatever else that says", () =>
    Effect.gen(function*() {
      const form = (more: string) => ({
        "https://a.example": `<form><label>Email <input></label>${more}<button>Send</button></form>`
      })
      const sending = Effect.andThen(Page.goto("https://a.example"), Page.fill(Locator.label("Email"), "ada@a.example"))
      isDone(yield* again(form(""), sending, form("<label>Phone <input></label><button>Save</button>")))
    }))
})

describe("a walk that stops", () => {
  const order = {
    "https://shop.example": `<form action="/ordered"><button>Order</button></form>`,
    "https://shop.example/ordered": "Thanks"
  }
  const ordering = Effect.andThen(Page.goto("https://shop.example"), Page.click(button("Order")))
  const orders = Effect.map(TestBrowser.acts, (acts) => Array.filter(acts, (act) => act === `click "Order"`).length)

  it.effect("doesn't do an act again that may be done, unless told to", () =>
    Effect.gen(function*() {
      const [, walk] = yield* Walk.record(ordering).pipe(Effect.provide(TestBrowser.layer(order)))
      yield* Effect.gen(function*() {
        const { left, message } = yield* Effect.flip(Walk.replay(walk))
        assert.include(message, "The walk stopped with 1 to go.")
        assert.include(message, "It may have been done all the same.")
        const kept = yield* Effect.flatMap(encode(left), decode)
        for (const rest of [left, kept]) {
          const stopped = yield* Effect.flip(Walk.replay(rest))
          assert.include(stopped.message, `Couldn't click "Order": a walk stopped in it, so it may be done already.`)
          assert.strictEqual(yield* orders, 1)
        }
        yield* Effect.flip(Walk.replay(Array.map(left, ({ act, tab }) => ({ act, tab }))))
        assert.strictEqual(yield* orders, 2)
      }).pipe(Effect.provide(TestBrowser.layer({ "https://shop.example": order["https://shop.example"] })))
      yield* Effect.gen(function*() {
        const { left } = yield* Walk.replay(walk).pipe(
          Act.transform((perform, act) =>
            act._tag === "Click" ? Effect.andThen(perform, Act.refuse("Too late.")) : perform
          ),
          Effect.flip
        )
        assert.deepStrictEqual(Array.map(left, ({ mayBeDone }) => mayBeDone), [true])
      }).pipe(Effect.provide(TestBrowser.layer(order)))
    }))

  it.effect("does so where the last act leads to another site", () =>
    Effect.gen(function*() {
      const shop = (to: string) => ({
        "https://shop.example": `<a href="${to}">Pay</a>`,
        "https://pay.example": "Pay here",
        "https://other.example": "Pay here"
      })
      const paying = Effect.andThen(Page.goto("https://shop.example"), link("Pay"))
      const [, , end] = yield* again(shop("https://pay.example"), paying, shop("https://other.example"))
      const why = "it led to https://other.example/, and to https://pay.example/ when it was recorded."
      assert.strictEqual(end, `The walk stopped with 0 to go. Couldn't go on after click "Pay": ${why}`)
      isDone(yield* again(shop("https://pay.example/?order=1"), paying, shop("https://pay.example/?order=2")))
    }))

  it.effect("leaves the texts of this time, and takes the same ones again", () =>
    Effect.gen(function*() {
      const site = {
        "https://a.example":
          `<label>City <input></label><label>Guests <input></label><label>Pin <input type="password"></label>`
      }
      const booking = Effect.gen(function*() {
        yield* Page.goto("https://a.example")
        yield* Page.fill(Locator.label("City"), "Bergen")
        yield* Page.fill(Locator.label("Guests"), "2")
        yield* Page.fill(Locator.label("Pin"), "1234")
      })
      const [, walk] = yield* Walk.record(booking).pipe(Effect.provide(TestBrowser.layer(site)))
      const texts = { City: "Oslo", Guests: "5", Pin: "5678" }
      yield* Effect.gen(function*() {
        const isRefusing = Act.guard((act) => Effect.succeed(act._tag !== "Fill" || act.element.name !== "Guests"))
        const { left } = yield* Effect.flip(isRefusing(Walk.replay(walk, texts)))
        assert.notInclude(yield* encode(left), "5678")
        yield* Walk.replay(left, texts)
        yield* Walk.replay(left)
        assert.deepStrictEqual(Array.takeRight(yield* TestBrowser.acts, 4), [
          `fill "Guests" with "5"`,
          `fill "Pin" with <redacted>`,
          `fill "Guests" with "5"`,
          `fill "Pin" with <redacted>`
        ])
        const { message } = yield* Effect.flip(Walk.replay(left, { Town: "Oslo" }))
        assert.include(message, `the walk writes in "Guests", "Pin", "City".`)
      }).pipe(Effect.provide(TestBrowser.layer(site)))
    }))

  it.effect("does so before it begins where one text can't be placed, or a secret isn't there", () =>
    Effect.gen(function*() {
      const address = (name: string) => `<fieldset><legend>${name}</legend><label>Name <input></label></fieldset>`
      const site = {
        "https://a.example": `${address("Invoice")}${address("Delivery")}<label>Pin <input type="password"></label>`,
        "https://ada:hunter2@a.example": ""
      }
      const nameIn = (group: string, name: string) =>
        Page.fill(Locator.label("Name").pipe(Locator.inside(Locator.role("group", { name: group }))), name)
      const naming = (invoice: string, delivery: string) =>
        Effect.all([Page.goto("https://a.example"), nameIn("Invoice", invoice), nameIn("Delivery", delivery)], {
          concurrency: 1
        })
      const eve = (walk: Walk.Walk) => Walk.replay(walk, { Name: "Eve" })
      const [several] = yield* again(site, naming("Ada", "Bob"), site, eve)
      assert.include(several, `Couldn't write in "Name": the walk writes several texts under this name.`)
      isDone(yield* again(site, naming("Ada", "Ada"), site, eve))

      const fromFile = (walk: Walk.Walk) =>
        Effect.flatMap(Effect.orDie(Effect.flatMap(encode(walk), decode)), (walk) => Walk.replay(walk))
      const [address1] = yield* again(site, Page.goto("https://ada:hunter2@a.example"), site, fromFile)
      assert.include(address1, "a secret in this address wasn't kept")
      const pressing = Effect.all([
        Page.goto("https://a.example"),
        Page.click(Locator.label("Pin")),
        Page.press("7")
      ], { concurrency: 1 })
      const [key] = yield* again(site, pressing, site, fromFile)
      assert.include(key, "Couldn't press <redacted>: a secret isn't kept.")
      isDone(yield* again(site, pressing))
    }))
})

describe("the tabs of a walk", () => {
  it.effect("are the ones that the same acts open, and are closed in the end", () =>
    Effect.gen(function*() {
      const product = (name: string) => `<form action="/cart/${name}"><button>Add</button></form>`
      const site = {
        "https://shop.example":
          `<a href="/lamp" target="_blank">Lamp</a><a href="/desk" target="_blank">Desk</a><button>Go on</button>`,
        "https://shop.example/lamp": product("lamp"),
        "https://shop.example/desk": product("desk"),
        "https://shop.example/cart/lamp": "",
        "https://shop.example/cart/desk": ""
      }
      const comparing = Effect.gen(function*() {
        yield* Page.goto("https://shop.example")
        const list = yield* Page.Page
        // Nothing is done in the first tab, which stays open meanwhile.
        yield* Page.click(button("Add")).pipe(
          Effect.provide(Page.layerOpenedBy(link("Desk"))),
          Effect.provideService(Page.Page, list),
          Effect.provide(Page.layerOpenedBy(link("Lamp")))
        )
      })
      const [, walk] = yield* Walk.record(comparing).pipe(Effect.provide(TestBrowser.layer(site)))
      yield* Effect.gen(function*() {
        const end = yield* Walk.replay(walk)
        assert.strictEqual(yield* Effect.provideService(Page.url, Page.Page, end), "https://shop.example/cart/desk")
        const { id } = yield* Page.Page
        assert.deepStrictEqual(Array.map(yield* Browser.pages, (page) => page.id), [id, end.id])
      }).pipe(Effect.provide(TestBrowser.layer(site)))
    }))

  it.effect("are none that another page opens at the same time", () =>
    Effect.gen(function*() {
      const site = {
        "https://a.example": `<a href="/window" target="_blank">Sign in</a>`,
        "https://a.example/window": `<label>Name <input></label>`
      }
      const signingIn = Effect.gen(function*() {
        yield* Page.goto("https://a.example")
        yield* Page.fill(Locator.label("Name"), "Ada").pipe(Effect.provide(Page.layerOpenedBy(link("Sign in"))))
      })
      const [, walk] = yield* Walk.record(signingIn).pipe(Effect.provide(TestBrowser.layer(site)))
      yield* Effect.gen(function*() {
        yield* Page.goto("https://a.example")
        const other = yield* Page.Page
        const opensToo = Effect.provideService(link("Sign in"), Page.Page, other)
        const end = yield* Walk.replay(walk, { Name: "Bob" }).pipe(
          Act.transform((perform, act) => act._tag === "Click" ? Effect.andThen(opensToo, perform) : perform),
          Effect.provide(Page.layer)
        )
        const name = Page.textOf(Locator.label("Name"))
        assert.strictEqual(yield* Effect.provideService(name, Page.Page, end), "Bob")
        const opened = Array.filter(yield* Browser.pages, ({ opener }) => opener === other.id)
        const theirs = yield* Effect.forEach(opened, (page) => Effect.provideService(name, Page.Page, page), {
          concurrency: 1
        })
        assert.deepStrictEqual(theirs, [""])
      }).pipe(Effect.provide(TestBrowser.layer(site)))
    }))
})
