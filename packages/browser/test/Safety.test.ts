/** What must not leak or go wrong: secrets in fields and addresses, acts approved before a page changed, stray keys. */
import { assert, describe, it } from "@effect/vitest"
import * as Act from "effect-browser/Act"
import * as Locator from "effect-browser/Locator"
import * as Outline from "effect-browser/Outline"
import * as Page from "effect-browser/Page"
import * as PageEvent from "effect-browser/PageEvent"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import { flow } from "effect/Function"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

const toJson = /*#__PURE__*/ Schema.encodeEffect(
  /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.toCodecJson(Act.Act))
)
const eventToJson = /*#__PURE__*/ Schema.encodeEffect(
  /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.toCodecJson(PageEvent.PageEvent))
)
/** Keeps each act of a program, in words and as JSON. */
const keeping = (kept: Array<string>) =>
  Act.guard(Effect.fnUntraced(function*(act) {
    kept.push(Act.format(act), yield* Effect.orDie(toJson(act)))
  }))
const failing = flow(Effect.flip<void, { readonly message: string }, Page.Page>, Effect.map(({ message }) => message))

describe("a field for a secret", () => {
  const site = TestBrowser.layer({
    "https://pay.example/saved": `<label>Password <input type="password" value="hunter2"></label>`,
    "https://pay.example":
      `<label>Password <input type="password"></label><label>Card <input autocomplete="cc-number"></label>
      <label>Code <input autocomplete="section-a one-time-code"></label><label>Name <input autocomplete="name"></label>`
  })
  it.effect("keeps what a program writes there as it is", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://pay.example")
      const kept: Array<string> = []
      yield* Effect.gen(function*() {
        yield* Page.fill(Locator.label("Password"), "hunter2")
        yield* Page.type("!")
        yield* Page.fill(Locator.label("Card"), "4111111111111111")
        yield* Page.fill(Locator.label("Code"), "123456")
        yield* Page.fill(Locator.label("Name"), "Ada")
      }).pipe(keeping(kept))
      const held = yield* Page.evaluate(
        Schema.Array(Schema.String),
        () => globalThis.Array.from(document.querySelectorAll("input"), ({ value }) => value)
      )
      assert.deepStrictEqual(held, ["hunter2!", "4111111111111111", "123456", "Ada"])
      kept.push(Outline.format(yield* Page.outline), ...yield* TestBrowser.acts)
      const said = Array.join(kept, "\n")
      for (const secret of ["hunter2", "4111", "123456"]) assert.notInclude(said, secret)
      for (const words of [`fill "Card" with <redacted>`, "type <redacted>", `"Code" = "••••"`, `"Name" = "Ada"`]) {
        assert.include(said, words)
      }
      assert.include(said, `"isSecret":true`)
    }).pipe(Effect.provide(site)))

  it.effect("stays one when the page shows what it holds", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://pay.example/saved")
      yield* Page.evaluate(Schema.Void, () => {
        document.querySelector("input")?.setAttribute("type", "text")
      })
      yield* Page.click(Locator.label("Password"))
      yield* Page.type("!")
      assert.include(Outline.format(yield* Page.outline), `"Password" = "••••"`)
      assert.deepStrictEqual(Array.takeRight(yield* TestBrowser.acts, 1), ["type <redacted>"])
    }).pipe(Effect.provide(site)))
})

describe("an address", () => {
  const cases = [
    ["https://ada:pw@a.example/x?q=1", "https://a.example/x?q=1"],
    [
      "https://a.example/?access_token=abc&chain=eth#id_token=def",
      "?access_token=<redacted>&chain=eth#id_token=<redacted>"
    ],
    ["https://a.example/cb?code=4f9aQ81kd02mzPq7&state=x", "cb?code=<redacted>&state=x"],
    ["https://a.example/stock?code=AAPL&tokenAddress=0xdead", "stock?code=AAPL&tokenAddress=0xdead"],
    [
      "https://a.example/p;jsessionid=9A?user%5Bpassword%5D=x%26y",
      "p;jsessionid=<redacted>?user%5Bpassword%5D=<redacted>"
    ],
    [
      "https://a.example/#/in?next=https%3A%2F%2Fb.example%3Ftoken%3Dabc%26lang%3Dno",
      "%3Ftoken%3D<redacted>%26lang%3Dno"
    ],
    [
      "https://a.example/in?user_otp_1=12&emailOtpValue=9&laptops=x",
      "in?user_otp_1=<redacted>&emailOtpValue=<redacted>&laptops=x"
    ],
    ["data:text/html,<a href='?token=abc'>x</a>", "?token=abc"]
  ] as const
  it.effect("goes without its secrets into words and data, but not to a program", () =>
    Effect.gen(function*() {
      for (const [to, wanted] of cases) {
        const act = Act.Act.cases.Goto.make({ url: to, to })
        const json = yield* toJson(act)
        assert.include(Act.format(act), wanted)
        assert.strictEqual(String.split(json, wanted).length, 3, json)
        assert.strictEqual(act.to, to)
      }
    }))

  it.effect("goes without them where a page says it, and a prompt without the text that it got", () =>
    Effect.gen(function*() {
      const on = { at: DateTime.makeUnsafe(0), page: Page.Id.make("1") }
      const { DialogAnswered, ScriptFailed } = PageEvent.PageEvent.cases
      const message = "GET https://a.example/?access_token=abc&page=2 failed"
      const events = [
        ScriptFailed.make({ ...on, message }),
        DialogAnswered.make({ ...on, kind: "prompt", message: "Password?", answer: "hunter2" }),
        DialogAnswered.make({ ...on, kind: "confirm", message: "Sure?", answer: "false" })
      ]
      const [failed = "", prompt = "", confirm = ""] = yield* Effect.forEach(events, (event) => eventToJson(event), {
        concurrency: 1
      })
      assert.include(failed, "GET https://a.example/?access_token=<redacted>&page=2 failed")
      assert.include(prompt, `"answer":"<redacted>"`)
      assert.include(confirm, `"answer":"false"`)
    }))

  const site = TestBrowser.layer({
    "https://a.example": `<a href="/b?token=abc&page=2">Next</a>`,
    "https://a.example/b": `<title>B</title><p>Two</p>`
  })
  it.effect("does so where a page has it", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const kept: Array<string> = []
      yield* Page.click(Locator.text("Next")).pipe(keeping(kept))
      assert.strictEqual(yield* Page.url, "https://a.example/b?token=abc&page=2")
      kept.push(
        Outline.format(yield* Page.outline),
        yield* failing(Page.goto("https://nobody:pw@b.example/?token=abc"))
      )
      const said = Array.join(kept, "\n")
      for (const secret of ["abc", "nobody", "pw"]) assert.notInclude(said, secret)
      assert.include(said, `"leadsTo":"https://a.example/b?token=<redacted>&page=2"`)
    }).pipe(Effect.provide(site)))
})

describe("an act that a guard lets pass", () => {
  const site = TestBrowser.layer({
    "https://shop.example":
      `<button id="pay">Pay €10</button><div id="tip" data-testid="tip">Tip €1</div><table><tr><td>Coin</td><td id="price" data-testid="price">64,123.50</td>
      <td><button id="buy">Buy</button></td></tr><tr><td id="invoice">Invoice 1041</td><td><button>Refund</button></td></tr></table>
      <button id="empty">Empty</button><ul><li><b id="who">Ada</b> <button id="delete">Delete</button></li></ul>`
  })
  /** Clicks, while the page changes under a guard that lets everything pass, and gives what it judged. */
  const clicking = (target: Locator.Locator, change: () => void) =>
    Effect.gen(function*() {
      yield* Page.goto("https://shop.example")
      const judged: Array<string> = []
      yield* Page.click(target).pipe(Act.guard((act) => {
        if (act._tag === "Click") judged.push(`${act.element.name}, ${act.element.within}`)
        return Page.evaluate(Schema.Void, change)
      }))
      return judged
    })
  it.effect("is not done to something else", () =>
    Effect.gen(function*() {
      const failures = yield* Effect.forEach(
        [
          clicking(Locator.role("button", { name: /Pay/ }), () => {
            const pay = document.querySelector("#pay")
            pay?.setAttribute("aria-label", pay.getAttribute("aria-label") === "Pay €1000" ? "Pay €2000" : "Pay €1000")
          }),
          clicking(Locator.testId("tip"), () => document.querySelector("#tip")?.append("00")),
          clicking(Locator.text("Delete"), () => {
            const who = document.querySelector("#who")
            who?.replaceChildren(who.textContent === "Bob" ? "Eve" : "Bob")
          }),
          clicking(Locator.role("button", { name: "Buy" }), () => history.pushState(null, "", `${location.href}other`))
        ],
        failing,
        { concurrency: 1 }
      )
      const at = "at https://shop.example/"
      assert.deepStrictEqual(failures, [
        `Couldn't click "Pay €1000": button "Pay €1000" ${at} changed after a guard judged it, to button "Pay €2000" ${at}.`,
        `Couldn't click "Tip €100": div "Tip €100" ${at} changed after a guard judged it, to div "Tip €10000" ${at}.`,
        `Couldn't click "Delete": button "Delete" in listitem "Bob Delete" ${at} changed after a guard judged it, to ` +
        `button "Delete" in listitem "Eve Delete" ${at}.`,
        `Couldn't click "Buy": button "Buy" in row "Coin 64,123.50 Buy" ${at}other changed after a guard judged it, to ` +
        `button "Buy" in row "Coin 64,123.50 Buy" ${at}otherother.`
      ])
      assert.strictEqual(Array.filter(yield* TestBrowser.acts, String.startsWith("click")).length, 0)
    }).pipe(Effect.provide(site)))

  it.effect("is judged again as it is now, where it changed once", () =>
    Effect.gen(function*() {
      const [pay, invoice, longer, all, other] = yield* Effect.all([
        clicking(Locator.role("button", { name: /Pay/ }), () =>
          document.querySelector("#pay")?.setAttribute("aria-label", "Pay €1000")),
        // As a list does that is drawn anew with one row less.
        clicking(Locator.role("button", { name: "Refund" }), () =>
          document.querySelector("#invoice")?.replaceChildren("Invoice 1042")),
        clicking(Locator.role("button", { name: "Refund" }), () =>
          document.querySelector("#invoice")?.replaceChildren("Invoice 10410")),
        clicking(Locator.role("button", { name: /Empty/ }), () =>
          document.querySelector("#empty")?.replaceChildren("Empty all")),
        // The guard pauses each time, and another row says more.
        clicking(Locator.role("button", { name: "Buy" }), () => {
          const row = document.querySelector("tr")
          const other = row?.cloneNode(true)
          if (other instanceof HTMLElement && row?.querySelector("#price")) {
            other.querySelector("#price")?.replaceWith("64,123.50 fee")
            row.replaceWith(other)
          }
        }).pipe(Act.guard((act) =>
          act._tag === "Click" ? Act.pauseUntil(Effect.void) : Effect.void
        ))
      ], { concurrency: 1 })
      assert.deepStrictEqual(pay, ["Pay €10, ", "Pay €1000, "])
      assert.deepStrictEqual(invoice, [
        `Refund, row "Invoice 1041 Refund"`,
        `Refund, row "Invoice 1042 Refund"`
      ])
      assert.strictEqual(longer.length, 2)
      assert.deepStrictEqual(all, ["Empty, ", "Empty all, "])
      assert.strictEqual(other.length, 2)
    }).pipe(Effect.provide(site)))

  it.effect("is done though a price beside it moves, its row shows a button, or the element is drawn anew", () =>
    Effect.gen(function*() {
      const price = () => document.querySelector("#price")?.replaceChildren("64,125.10")
      const judged = yield* Effect.all([
        clicking(Locator.role("button", { name: "Buy" }), price),
        clicking(Locator.testId("price"), price),
        clicking(Locator.role("button", { name: "Buy" }), () => {
          const row = document.querySelector("tr")
          const drawn = row?.cloneNode(true)
          if (drawn instanceof HTMLElement) drawn.querySelector("#price")?.replaceChildren("64,127.00")
          if (drawn) row?.replaceWith(drawn)
        }),
        clicking(Locator.text("Delete"), () => document.querySelector("li")?.prepend("Edit")),
        clicking(Locator.role("button", { name: "Buy" }), () => {
          const buy = document.querySelector("#buy")
          buy?.replaceWith(buy.cloneNode(true))
        })
      ], { concurrency: 1 })
      assert.deepStrictEqual(Array.map(judged, Array.length), [1, 1, 1, 1, 1])
      assert.strictEqual(Array.filter(yield* TestBrowser.acts, (act) => act === `click "Buy"`).length, 3)
    }).pipe(Effect.provide(site)))
})

describe("a guard", () => {
  const site = TestBrowser.layer({
    "https://shop.example/cart":
      `<form action="/pay"><input name="card" aria-label="Card"><input aria-label="Name"><button>Pay</button>
        <button formaction="https://other.example/later"><b>Later</b></button><button type="reset">Clear</button>
        <button formmethod="dialog">Close</button><div role="button">Help</div><button type="button">Add</button>
        <label><i>Agree</i> <input type="checkbox"></label><label for="news"><i>News</i></label><input type="checkbox" id="news" checked></form>
      <form action="/day"><input aria-label="Dated"><input type="date"></form>
      <form action="/go"><input aria-label="Barred"><input type="checkbox" aria-label="Ticked">
        <button disabled>Not yet</button><button>Go on</button></form>
      <form id="search" action="/find"><input aria-label="Search"></form><button form="search">Find</button>
      <form method="dialog"><input aria-label="Note"><button>Done</button></form><input aria-label="Alone">
      <form><input aria-label="One"><input aria-label="Two"></form><a href="?page=2"><i>Next</i></a>
      <form><button>Here</button></form><a href="/pay"><button type="button">Go</button></a>`
  })
  it.effect("hears of the control that the words are in, or of the field that they label", () =>
    Effect.gen(function*() {
      const heard: Array<string> = []
      yield* Page.goto("https://shop.example/cart")
      for (const text of ["Later", "Next", "Agree", "News"]) {
        yield* Page.click(Locator.text(text)).pipe(
          Act.guard((act) => {
            if (act._tag !== "Click") return Effect.void
            heard.push(`${act.element.role} ${act.element.name} ${act.element.isTicked ?? ""}`)
            return Act.refuse("no")
          }),
          Effect.flip
        )
      }
      assert.deepStrictEqual(heard, ["button Later ", "link Next ", "checkbox Agree false", "checkbox News true"])
    }).pipe(Effect.provide(site)))

  it.effect("hears where a press or Enter sends a form", () =>
    Effect.gen(function*() {
      const heard: Record<string, string> = {}
      const asking = Act.guard((act) => {
        if ("element" in act) heard[act.element.name] = act.element.leadsTo ?? "nowhere"
        return Act.refuse("no")
      })
      yield* Page.goto("https://shop.example/cart#total")
      for (const text of ["Pay", "Here", "Go", "Later", "Clear", "Close", "Help", "Add", "Find", "Done", "Next"]) {
        yield* Effect.flip(asking(Page.click(Locator.text(text))))
      }
      for (const label of ["Card", "Search", "Note", "Alone", "One", "Dated", "Barred", "Ticked"]) {
        yield* Page.click(Locator.label(label))
        yield* Effect.flip(asking(Page.type("4")))
        assert.strictEqual(heard[label], "nowhere")
        yield* Effect.flip(asking(Page.press("Enter")))
      }
      assert.deepStrictEqual(heard, {
        Pay: "https://shop.example/pay",
        Here: "https://shop.example/cart",
        Go: "https://shop.example/pay",
        Later: "https://other.example/later",
        Clear: "nowhere",
        Close: "nowhere",
        Help: "nowhere",
        Add: "nowhere",
        Find: "https://shop.example/find",
        Done: "nowhere",
        Next: "https://shop.example/cart?page=2",
        Card: "https://shop.example/pay",
        Search: "https://shop.example/find",
        Note: "nowhere",
        Alone: "nowhere",
        One: "nowhere",
        // A date is no text, and where one is written the first button decides, though it is off.
        Dated: "https://shop.example/day",
        Barred: "nowhere",
        Ticked: "https://shop.example/go"
      })
    }).pipe(Effect.provide(site)))
})

describe("typing with the cursor on a control", () => {
  const site = TestBrowser.layer({
    "https://a.example": `<button onclick="document.title = 'gone'">Delete all</button><label>Name <input></label>`
  })
  it.effect("presses nothing by a space, but leaves letters to the page", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      yield* Page.click(Locator.text("Delete all"))
      const wrong = `Couldn't type "hello world": button "Delete all" is another kind of element.`
      assert.strictEqual(yield* failing(Page.type("hello world")), wrong)
      assert.include(yield* failing(Page.type(Redacted.make("a\n"))), "type <redacted>: button")
      yield* Page.type("hello")
      yield* Page.click(Locator.label("Name"))
      yield* Page.type("hello world")
      assert.strictEqual(yield* Page.textOf(Locator.label("Name")), "hello world")
    }).pipe(Effect.provide(site)))
})
