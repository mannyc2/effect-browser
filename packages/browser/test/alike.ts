/**
 * Programs that have to end alike in a test's browser and in Chrome. `TestBrowser.test.ts` runs them in the one, and
 * `checks/acts.ts` in the other.
 */
import * as Browser from "effect-browser/Browser"
import * as Locator from "effect-browser/Locator"
import * as Page from "effect-browser/Page"
import type * as PageError from "effect-browser/PageError"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

interface Alike {
  readonly program: Effect.Effect<unknown, PageError.PageError | Schema.SchemaError, Page.Page | Browser.Browser>
  readonly wanted: unknown
}

const start = "https://alike.example/"
/** This at the start, and at every other address a page that says how it was asked for. */
const on = (body: string) =>
  Browser.onRequest("https://alike.example/*", (request) =>
    Effect.gen(function*() {
      const asked = String.trim(`${request.method} ${request.url} ${yield* request.text}`)
      const html = request.url === start ? body : `<p>${String.replaceAll(asked, "&", "&amp;")}</p>`
      return HttpServerResponse.html(`<!doctype html><meta charset="utf-8"><body>${html}</body>`)
    }))
/** How the page was asked for that a form or a link led to. */
const led = Effect.flatMap(Page.waitFor(Locator.text(/^(GET|POST) /)), Page.textOf)
/** Where the tab is when nothing more is to come. */
const stayed = Effect.andThen(Page.settled, Page.url)
/** For acts that wait for their target themselves. */
const atOnce = Effect.provideService(Page.Ready, Effect.void)
const press = Effect.fnUntraced(function*(...all: ReadonlyArray<string>) {
  yield* Effect.forEach(all, Page.press, { concurrency: 1, discard: true })
})
/** What has the cursor, and what that holds. */
const cursor = Page.evaluate(Schema.String, () => {
  const e = document.activeElement
  const name = e?.getAttribute("aria-label") ?? "nothing"
  if (e instanceof HTMLInputElement && e.type === "checkbox") return `${name} ${e.checked ? "ticked" : "clear"}`
  return e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement ? `${name} ${e.value}` : name
})
const name = Locator.label("Name")
/** What an act that fails says, and whether it may be tried again. */
const told = <R>(act: Effect.Effect<void, PageError.PageError, R>) =>
  Effect.map(Effect.flip(act), ({ isRetryable, message }) => `${message} ${isRetryable}`)

export const alike: Readonly<Record<string, Alike>> = {
  "a form goes with what the pressed button says": {
    program: Effect.forEach(
      ["Buy", "Save", "Plain"],
      (text) => Effect.andThen(Page.goto(start), Effect.andThen(Page.click(Locator.text(text)), led)),
      { concurrency: 1 }
    ).pipe(
      atOnce,
      on(`<form id="order" action="/sent?old=1">
      <input name="item" value="Tea &amp; cake"><input value="no name"><input name="off" value="x" disabled>
      <fieldset disabled><legend><input name="kept" value="1"></legend><input name="lost" value="x"></fieldset>
      <input type="checkbox" name="gift" checked><input type="checkbox" name="fast">
      <select name="size" multiple><option selected>S</option><option selected value="m">M</option><option>L</option>
      <option selected disabled>XL</option></select><textarea name="note">a\nb</textarea>
      <button name="do" value="buy">Buy</button> <button name="empty">Plain</button>
      <button name="do" value="save" formaction="/later" formmethod="post">Save</button>
      </form><input name="outside" value="o" form="order">`)
    ),
    wanted: [
      "GET https://alike.example/sent?item=Tea+%26+cake&kept=1&gift=on&size=S&size=m&note=a%0D%0Ab&do=buy&outside=o",
      "POST https://alike.example/later item=Tea+%26+cake&kept=1&gift=on&size=S&size=m&note=a%0D%0Ab&do=save&outside=o",
      "GET https://alike.example/sent?item=Tea+%26+cake&kept=1&gift=on&size=S&size=m&note=a%0D%0Ab&empty=&outside=o"
    ]
  },
  "Enter sends a form, or not": {
    program: Effect.gen(function*() {
      const enter = (label: string) => Effect.andThen(Page.click(Locator.label(label)), Page.press("Enter"))
      const sent = yield* Effect.forEach(
        ["Alone", "Dated", "Buttons", "Box"],
        (label) => Effect.andThen(Page.goto(start), Effect.andThen(enter(label), led)),
        { concurrency: 1 }
      )
      yield* Page.goto(start)
      yield* Effect.forEach(["Two", "Off", "Grouped", "Lone box"], enter, { concurrency: 1, discard: true })
      return [...sent, yield* stayed]
    }).pipe(
      atOnce,
      on(`<form action="/sent"><input name="alone" aria-label="Alone"></form>
      <form action="/sent"><input name="two" aria-label="Two"><input name="more"></form>
      <form action="/sent"><input name="dated" aria-label="Dated"><input name="day" type="date"></form>
      <form action="/sent"><input aria-label="Buttons"><button type="button">No</button>
      <button name="do" value="1">First</button><button name="do" value="2">Second</button></form>
      <form action="/sent"><input aria-label="Off"><button disabled>Not yet</button>
      <button name="do" value="2">Go</button></form>
      <form action="/sent"><input aria-label="Grouped"><fieldset disabled><button>Not yet</button></fieldset></form>
      <form action="/sent"><input type="checkbox" aria-label="Box"><button disabled>Not yet</button>
      <button name="do" value="2">Go</button></form>
      <form action="/sent"><input type="checkbox" aria-label="Lone box"></form>`)
    ),
    wanted: [
      "GET https://alike.example/sent?alone=",
      "GET https://alike.example/sent?dated=&day=",
      "GET https://alike.example/sent?do=1",
      "GET https://alike.example/sent?do=2",
      start
    ]
  },
  "a link within the page keeps what its fields hold": {
    program: Effect.gen(function*() {
      const now = Effect.zipWith(Page.url, Page.textOf(name), (url, text) => `${url} ${text}`)
      yield* Page.goto(start)
      yield* Page.fill(name, "Ada")
      const linked = yield* Effect.andThen(Page.click(Locator.text("More")), now)
      const gone = yield* Effect.andThen(Page.goto(`${start}#other`), now)
      return [linked, gone, yield* Page.back.pipe(Effect.andThen(Page.back), Effect.andThen(now))]
    }).pipe(atOnce, on(`<input aria-label="Name"><a href="#more"><b>More</b></a><p id="more">There</p>`)),
    wanted: ["https://alike.example/#more Ada", "https://alike.example/#other Ada", "https://alike.example/ Ada"]
  },
  "keys write, erase and move on": {
    program: Effect.gen(function*() {
      const then = <E, R>(act: Effect.Effect<void, E, R>) => Effect.andThen(act, cursor)
      yield* Page.goto(start)
      yield* Page.fill(name, "Ada L")
      yield* press("Backspace", "Backspace", "ArrowLeft", "Delete")
      return [
        yield* then(Page.type("am")),
        yield* then(Effect.andThen(press("Control+A"), Page.type("Eve"))),
        yield* then(press("Tab", ">", "Enter")),
        yield* then(Effect.andThen(press("Tab"), Effect.andThen(Page.type("1a2"), press("Backspace")))),
        yield* then(press("Tab")),
        yield* then(press("Tab", "Space")),
        // After the last one no element of the page has the cursor, and then the first one again.
        yield* then(press("Tab")),
        yield* then(press("Tab")),
        yield* then(press("Tab", "Z")),
        yield* then(press("Shift+Tab"))
      ]
    }).pipe(on(`<input aria-label="Name"><input aria-label="Off" disabled><textarea aria-label="Note">abc</textarea>
      <input aria-label="Count" type="number"><div style="display:none"><input aria-label="Hidden"></div>
      <input aria-label="A" type="radio" name="r"><input aria-label="B" type="radio" name="r" checked>
      <button aria-label="Early" tabindex="1">Early</button><button aria-label="Never" tabindex="-1">Never</button>
      <input aria-label="Last" type="checkbox">`)),
    wanted: [
      "Name Adam",
      "Name Eve",
      "Note >\nabc",
      "Count 1",
      "B on",
      "Last ticked",
      "nothing",
      "Early",
      "Name Z",
      "Early"
    ]
  },
  "a control takes Enter or Space, and no letters": {
    program: Effect.gen(function*() {
      const letters = Page.type("xy")
      const sent = yield* Effect.forEach(
        [[1, "Space"], [1, "Enter"], [2, "Enter"]] as const,
        Effect.fnUntraced(function*([tabs, key]) {
          yield* Page.goto(start)
          yield* press(...Array.replicate("Tab", tabs))
          yield* letters
          yield* Page.press(key)
          return yield* led
        }),
        { concurrency: 1 }
      )
      yield* Page.goto(start)
      yield* Effect.andThen(press("Tab", "Tab"), letters)
      // On a link a space only scrolls.
      yield* Effect.andThen(press("Space", "Tab"), letters)
      const isOpen = Effect.map(Page.text, String.includes("Folded"))
      return [...sent, yield* isOpen, yield* Effect.andThen(Page.press("Enter"), stayed), yield* isOpen]
    }).pipe(on(`<form action="/sent"><button name="go" value="1">Go</button></form><p><a href="/sent?link">Link</a></p>
      <details><summary>More</summary><p>Folded</p></details>`)),
    wanted: [
      "GET https://alike.example/sent?go=1",
      "GET https://alike.example/sent?go=1",
      "GET https://alike.example/sent?link",
      false,
      start,
      true
    ]
  },
  "a value in another form than its field takes changes nothing": {
    program: Effect.gen(function*() {
      const [day, share] = [Locator.label("Day"), Locator.label("Share")]
      yield* Page.goto(start)
      yield* Page.fill(day, "2026-05-03")
      const said = yield* Effect.forEach([Page.fill(day, "12/25/2026"), Page.fill(share, "150")], told, {
        concurrency: 1
      })
      const held = yield* Page.textOf(day)
      yield* Page.fill(day, "")
      return [...said, held, yield* Page.textOf(day)]
    }).pipe(on(`<input aria-label="Day" type="date"><input aria-label="Share" type="range" value="30">`)),
    wanted: [
      `Couldn't fill "Day" with "12/25/2026": textbox "Day" takes a text such as 2026-12-31. false`,
      `Couldn't fill "Share" with "150": slider "Share" takes a text such as 100. false`,
      "2026-05-03",
      ""
    ]
  },
  "a box is as it was asked for, or the program is told": {
    program: Effect.gen(function*() {
      const [red, blue] = [Locator.label("Red"), Locator.label("Blue")]
      yield* Page.goto(start)
      yield* Page.check(red)
      const said = yield* Effect.forEach([Page.check(red, false), Page.check(Locator.label("Wifi"))], told, {
        concurrency: 1
      })
      yield* Page.check(blue)
      yield* Page.check(red, false)
      return said
    }).pipe(on(`<label><input type="radio" name="c"> Red</label><label><input type="radio" name="c"> Blue</label>
      <div role="switch" aria-checked="false" aria-label="Wifi" style="width:40px;height:20px"></div>`)),
    wanted: [
      `Couldn't tick it: radio "Red" is another kind of element. true`,
      `Couldn't tick it: nothing matches switch "Wifi" that is ticked. false`
    ]
  },
  "a closed tab does nothing more": {
    program: Effect.gen(function*() {
      yield* Page.goto(start)
      yield* Page.close
      const tries: ReadonlyArray<Effect.Effect<unknown, PageError.PageError, Page.Page>> = [
        Page.click(Locator.text("Go")),
        Page.goto(start),
        Page.text,
        Page.title
      ]
      const ends = { onFailure: ({ message }: PageError.PageError) => message, onSuccess: () => "done" }
      return yield* Effect.forEach(tries, (act) => Effect.match(act, ends), { concurrency: 1 })
    }).pipe(Effect.provide(Page.layer), on(`<button>Go</button>`)),
    wanted: [
      `Couldn't click text "Go": the tab was closed.`,
      `Couldn't go to ${start}: the tab was closed.`,
      `Couldn't read the page: the tab was closed.`,
      `Couldn't run a function in the page: the tab was closed.`
    ]
  }
}
