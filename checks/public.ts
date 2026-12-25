/** Real websites: demos that anyone may play with, and a few well-known sites to read. */
import { Effect, Redacted, Schema } from "effect"
import { Browser, Locator, Outline, Page } from "effect-browser"
import { type Check, is, runAll } from "./harness.ts"

const site = "https://the-internet.herokuapp.com"
const text = (pattern: RegExp) => Page.waitFor(Locator.text(pattern)).pipe(Effect.timeout("10 seconds"))
const items = Effect.map(Page.find(Locator.role("listitem")), (all) => all.length)

const checks: Record<string, Check> = {
  "to-dos": Effect.gen(function*() {
    yield* Page.goto("https://demo.playwright.dev/todomvc/")
    for (const todo of ["water the plants", "call Ada", "buy tea"]) {
      yield* Page.fill(Locator.placeholder("What needs to be done?"), todo).pipe(Effect.andThen(Page.press("Enter")))
    }
    const row = Locator.role("listitem").pipe(Locator.showing("call Ada"))
    yield* Page.check(Locator.role("checkbox").pipe(Locator.inside(row)))
    yield* Page.click(Locator.role("link", { name: "Active" }))
    yield* text(/2 items left/)
    return is(
      yield* Page.evaluate(
        Schema.Any,
        () => Array.from(document.querySelectorAll(".todo-list li"), (li) => (li as HTMLElement).innerText)
      ),
      ["water the plants", "buy tea"]
    )
  }),
  "a shop": Effect.gen(function*() {
    yield* Page.goto("https://www.saucedemo.com/")
    yield* Page.fill(Locator.placeholder("Username"), "standard_user")
    yield* Page.fill(Locator.placeholder("Password"), Redacted.make("secret_sauce"))
    yield* Page.click(Locator.role("button", { name: "Login" }))
    yield* text(/^Products$/)
    yield* Page.select(Locator.role("combobox"), "Price (low to high)")
    yield* Page.click(Locator.testId("add-to-cart-sauce-labs-onesie")).pipe(
      Effect.catchReason("PageError", "NotFound", () => Page.click(Locator.attr("id", "add-to-cart-sauce-labs-onesie")))
    )
    yield* Page.click(Locator.attr("id", "shopping_cart_container"))
    yield* Page.click(Locator.role("button", { name: "Checkout" }))
    yield* Page.fill(Locator.placeholder("First Name"), "Ada")
    yield* Page.fill(Locator.placeholder("Last Name"), "L")
    yield* Page.fill(Locator.placeholder("Zip/Postal Code"), "1000")
    yield* Page.click(Locator.role("button", { name: "Continue" }))
    const total = yield* text(/^Total: /)
    yield* Page.click(Locator.role("button", { name: "Finish" }))
    yield* text(/Thank you for your order/)
    return Locator.textOf(total).includes("$8.63") ? undefined : Locator.textOf(total)
  }),
  "late content": Effect.gen(function*() {
    yield* Page.goto(`${site}/dynamic_loading/2`)
    yield* Page.click(Locator.role("button", { name: "Start" }))
    yield* Page.waitForGone(Locator.text(/Loading/)).pipe(Effect.timeout("10 seconds"))
    yield* text(/Hello World!/)
    return undefined
  }),
  "drag, menus, keys": Effect.gen(function*() {
    yield* Page.goto(`${site}/drag_and_drop`)
    yield* Page.drag(Locator.text("A"), Locator.text("B"))
    const order = yield* Page.evaluate(
      Schema.Any,
      () => Array.from(document.querySelectorAll("#columns header"), (h) => h.textContent)
    )
    yield* Page.goto(`${site}/hovers`)
    const [figure] = yield* Page.find(Locator.attr("alt", "User Avatar"))
    yield* Page.hover(figure!)
    yield* text(/name: user1/)
    yield* Page.goto(`${site}/key_presses`)
    yield* Page.press("ArrowLeft")
    yield* text(/You entered: LEFT/)
    yield* Page.goto(`${site}/dropdown`)
    yield* Page.select(Locator.role("combobox"), "Option 2")
    return is([order, yield* Page.textOf(Locator.role("combobox"))], [["B", "A"], "Option 2"])
  }),
  "dialogs and a new window": Effect.gen(function*() {
    yield* Page.goto(`${site}/javascript_alerts`)
    yield* Page.click(Locator.text("Click for JS Prompt")).pipe(Browser.onDialog(() => Effect.succeed("typed")))
    yield* text(/You entered: typed/)
    yield* Page.goto(`${site}/windows`)
    const title = yield* Page.title.pipe(Effect.provide(Page.layerOpenedBy(Page.click(Locator.text("Click Here")))))
    return is([title, (yield* Browser.pages).length], ["New Window", 1])
  }),
  "frames and shadow roots": Effect.gen(function*() {
    yield* Page.goto(`${site}/shadowdom`)
    const shadow = yield* Page.text
    yield* Page.goto(`${site}/nested_frames`)
    const frames = yield* Page.text
    yield* Page.goto(`${site}/iframe`)
    const editor = yield* Page.text
    return is([
      /Let's have some different text!/.test(shadow),
      ["LEFT", "MIDDLE", "RIGHT", "BOTTOM"].filter((part) => frames.includes(part)),
      /Your content goes here/.test(editor)
    ], [true, ["LEFT", "MIDDLE", "RIGHT", "BOTTOM"], true])
  }),
  "sign in and out": Effect.gen(function*() {
    yield* Page.goto(`${site}/login`)
    yield* Page.fill(Locator.label("Username"), "tomsmith")
    yield* Page.fill(Locator.label("Password"), Redacted.make("SuperSecretPassword!"))
    yield* Page.click(Locator.role("button", { name: /Login/ }))
    yield* text(/You logged into a secure area/)
    yield* Page.click(Locator.role("link", { name: /Logout/ }))
    yield* text(/You logged out/)
    return undefined
  }),
  "an encyclopedia": Effect.gen(function*() {
    yield* Page.goto("https://en.wikipedia.org/wiki/Main_Page")
    yield* Page.fill(Locator.role("searchbox", { name: "Search Wikipedia" }), "Coroutine")
    yield* Page.press("Enter")
    yield* Page.waitFor(Locator.role("heading", { name: "Coroutine" })).pipe(Effect.timeout("10 seconds"))
    const [rows] = [yield* Page.find(Locator.role("link", { name: "Melvin Conway" }))]
    return rows.length ? undefined : (yield* Page.text).slice(0, 300)
  }),
  "news and comments": Effect.gen(function*() {
    yield* Page.goto("https://news.ycombinator.com/")
    const [first] = yield* Page.find(Locator.text(/^\d+\scomments$/))
    yield* Page.click(first!)
    yield* Page.waitFor(Locator.text("add comment").pipe(Locator.inside(Locator.role("form")))).pipe(
      Effect.timeoutOption("1 second")
    )
    const url = yield* Page.url
    yield* Page.back
    return /item\?id=/.test(url) && (yield* Page.url) === "https://news.ycombinator.com/" ? undefined : url
  }),
  "a repository": Effect.gen(function*() {
    yield* Page.goto("https://github.com/Effect-TS/effect")
    yield* Page.click(Locator.role("link", { name: /^Issues \(?\d/ }))
    yield* Page.waitFor(Locator.role("link", { name: /^New issue/ })).pipe(
      Effect.timeout("10 seconds"),
      Effect.catch(() => Page.waitFor(Locator.role("heading", { name: /Issues/i })).pipe(Effect.timeout("5 seconds")))
    )
    return /\/issues/.test(yield* Page.url) ? undefined : yield* Page.url
  }),
  "documentation": Effect.gen(function*() {
    yield* Page.goto("https://developer.mozilla.org/en-US/docs/Web/API/AbortController")
    const outline = Outline.format(yield* Page.outline)
    yield* Page.click(
      Locator.role("link", { name: "AbortController.abort()" }).pipe(Locator.inside(Locator.role("main")))
    ).pipe(
      Effect.catchReason(
        "PageError",
        "Ambiguous",
        () =>
          Effect.flatMap(
            Page.find(
              Locator.role("link", { name: "AbortController.abort()" }).pipe(Locator.inside(Locator.role("main")))
            ),
            ([link]) => Page.click(link!)
          )
      )
    )
    yield* Page.waitFor(Locator.role("heading", { name: /AbortController: abort\(\) method/ })).pipe(
      Effect.timeout("10 seconds")
    )
    return outline.length > 3000 ? undefined : outline
  })
}
void items
await runAll(checks, { limit: "30 seconds", around: (program) => program as never, at: 6 })
