/** Input of every kind, guards around it, two tabs at once, and what a page tells of itself. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Clock, Deferred, Duration, Effect, Fiber, Layer, Option, Redacted, Schema, Stream } from "effect"
import { Act, Browser, Change, Locator, Outline, Page, PageError, PageEvent, Presentation, Walk } from "effect-browser"
import { HttpServerResponse } from "effect/http"
import { Socket } from "effect/socket"
import { once } from "node:events"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { alike } from "../packages/browser/test/alike.ts"
import { another, type Check, html, inWords, is, pages, runAll } from "./harness.ts"
import {
  approved,
  audited,
  budget,
  failedRequests,
  lastRow,
  logged,
  moved,
  noBanner,
  orElseHome,
  payOverdue,
  readyHere,
  recordedStrokes,
  slowly,
  steadyTyping,
  threeItems,
  total,
  withoutAdverts
} from "./programs/swaps.ts"

const start = "https://start.example/"
const on =
  (title: string, body: string, more: Record<string, HttpServerResponse.HttpServerResponse> = {}) =>
  <A, E, R>(program: Effect.Effect<A, E, R>) =>
    Effect.andThen(Page.goto(start), program).pipe(pages({ "start.example/": html(title, body), ...more }))
const evaluate = <A>(run: () => A) => Page.evaluate(Schema.Any, run) as Effect.Effect<Awaited<A>, unknown, Page.Page>
/** A connection that stalls before a message, for as many milliseconds as `waits` says. */
const stalling = (waits: (message: string) => number) =>
  Layer.effect(
    Socket.Socket,
    Effect.gen(function*() {
      const { reader, writer } = yield* Socket.Socket
      return Socket.make({
        reader,
        writer: Effect.map(writer, (near) => {
          const write: Socket.Writer["write"] = (chunk) => Effect.delay(near.write(chunk), waits(String(chunk)))
          return { write, writeAll: (chunks) => Effect.forEach(chunks, write, { concurrency: 1, discard: true }) }
        })
      })
    })
  )
/** A connection over which everything that Chrome says comes 100 ms late. */
const faraway = Layer.effect(
  Socket.Socket,
  Effect.gen(function*() {
    const { reader, writer } = yield* Socket.Socket
    return Socket.make({
      reader: Effect.map(reader, ({ pull, upgrade }) => ({
        pull: Effect.tap(pull, () => Effect.sleep("100 millis")),
        upgrade
      })),
      writer
    })
  })
)
/** A connection that lets nothing of Chrome's through for 800 ms, once it has brought five live pictures. */
const halting = Layer.effect(
  Socket.Socket,
  Effect.gen(function*() {
    const { reader, writer } = yield* Socket.Socket
    let pictures = 0
    return Socket.make({
      reader: Effect.map(reader, ({ pull, upgrade }) => ({
        upgrade,
        pull: Effect.tap(pull, (messages) => {
          const isPicture = messages.some((message) => String(message).includes("\"Page.screencastFrame\""))
          return isPicture && ++pictures === 5 ? Effect.sleep("800 millis") : Effect.void
        })
      })),
      writer
    })
  })
)
const over = (line: typeof halting) =>
  Browser.layer.pipe(
    Layer.provide(line),
    Layer.provide(Layer.unwrap(Effect.map(Chromium.headless, Chromium.socket))),
    Layer.provide(NodeServices.layer)
  )

const checks: Record<string, Check> = {
  // What a test's browser does as well, by the same programs.
  ...Object.fromEntries(
    Object.entries(alike).map(([name, { program, wanted }]) => [name, Effect.map(program, (got) => is(got, wanted))])
  ),
  "keys held, chords, two clicks": Effect.gen(function*() {
    yield* Page.click(Locator.text("Row")).pipe(Page.holding("Shift"))
    yield* Page.click(Locator.text("Row")).pipe(Page.holding("Alt+Shift"))
    yield* Page.click(Locator.text("Row"), { count: 2 })
    yield* Page.click(Locator.text("Row"), { button: "right" })
    yield* Page.click(Locator.label("Text"))
    yield* Page.type("ab")
    yield* Page.press("c").pipe(Page.holding("Shift"))
    yield* Page.press("Control+A")
    yield* Page.press("Control+C")
    yield* Page.press("ArrowRight")
    yield* Page.press("Control+V")
    yield* Page.press("+")
    yield* Page.press("Backspace")
    return is([yield* evaluate(() => (globalThis as any).log), yield* Page.textOf(Locator.label("Text"))], [[
      "click shift",
      "click alt shift",
      "click",
      "click",
      "dblclick",
      "contextmenu"
    ], "abCabC"])
  }).pipe(on(
    "Keys",
    `<div id="row">Row</div><label>Text <input></label><script>log = []
    for (const t of ["click", "dblclick", "contextmenu"]) row.addEventListener(t, (e) => { e.preventDefault(); log.push(t + (e.altKey ? " alt" : "") + (e.shiftKey ? " shift" : "")) })</script>`
  )),
  "a page that never ends loading": Effect.gen(function*() {
    yield* Page.goto(start)
    const [took] = yield* Effect.timed(Page.click(Locator.text("Count")))
    const title = yield* Page.title
    yield* Page.click(Locator.text("Next"))
    return is([title, Number.parseInt(String(took)) < 4e9, yield* Page.title], ["1", true, "Next"])
  }).pipe(
    Browser.onRequest("*/never.png", Effect.never),
    pages({
      "start.example/": html(
        "0",
        `<img src="/never.png"><button onclick="document.title++">Count</button><a href="/next">Next</a>`
      ),
      "start.example/next": html("Next", "")
    })
  ),
  "typing where no field has the cursor": Effect.gen(function*() {
    yield* Page.type("Héllo\n")
    yield* Page.click(Locator.label("Card"))
    yield* Page.type("42")
    return is([yield* Page.title, yield* Page.textOf(Locator.label("Card"))], ["HélloEnter", "42"])
  }).pipe(
    on(
      "",
      `<label>Card <input></label><script>onkeydown = (e) => { if (e.target === document.body) document.title += e.key }</script>`
    )
  ),
  "a point on nothing in particular": Effect.gen(function*() {
    const [empty, word] = yield* Effect.all([
      Effect.flip(Page.click({ x: 600, y: 600 }).pipe(Act.guard((act) => Act.refuse(Act.format(act))))),
      Effect.flip(Page.click({ x: 15, y: 15 }).pipe(Act.guard((act) => Act.refuse(Act.format(act)))))
    ], { concurrency: 1 })
    return is([empty.message, word.message], [
      `Couldn't click the page: click the page`,
      `Couldn't click "One" at 1%, 39%: click "One" at 1%, 39%`
    ])
  }).pipe(on("Points", `<p style="margin:0">One</p><p>Two</p>`)),
  "drag and drop": Effect.gen(function*() {
    yield* Page.drag(Locator.text("One"), Locator.text("Three"))
    const items = yield* evaluate(() => Array.from(document.querySelectorAll("li"), (li) => li.textContent))
    const knob = (yield* Page.find(Locator.testId("knob")))[0]!.box
    yield* Page.drag(Locator.testId("knob"), { x: knob.x + 150, y: knob.y + 5 })
    const moved = yield* evaluate(() => document.querySelector<HTMLElement>("[data-testid=knob]")!.style.left)
    return is([items, Math.abs(Number.parseInt(moved) - 145) < 12], [["Two", "Three", "One"], true])
  }).pipe(on(
    "Drag",
    `<ul><li draggable="true">One</li><li draggable="true">Two</li><li draggable="true">Three</li></ul>
    <div style="position:relative;height:20px"><div data-testid="knob" style="position:absolute;left:0;width:10px;height:10px;background:red"></div></div><script>
    let held; for (const li of document.querySelectorAll("li")) { li.ondragstart = (e) => { held = li; e.dataTransfer.setData("text/plain", li.textContent) }
      li.ondragover = (e) => e.preventDefault(); li.ondrop = (e) => { e.preventDefault(); if (e.dataTransfer.getData("text/plain") === "One") li.after(held) } }
    const knob = document.querySelector("[data-testid=knob]"); let from
    knob.onmousedown = (e) => { from = e.clientX }; onmousemove = (e) => { if (from !== undefined) knob.style.left = e.clientX - from + "px" }; onmouseup = () => { from = undefined }</script>`
  )),
  "a move on a canvas": Effect.gen(function*() {
    const from = yield* Clock.currentTimeMillis
    const shot = yield* moved
    const took = (yield* Clock.currentTimeMillis) - from
    return is([yield* evaluate(() => (globalThis as any).done), took > 1200, shot.data[0]], [
      true,
      true,
      0xff
    ])
  }).pipe(
    on(
      "Canvas",
      `<canvas id="c" width="400" height="300"></canvas><script>const g = c.getContext("2d"); done = false
    onkeydown = () => { const t0 = performance.now(); const draw = () => { const t = (performance.now() - t0) / 1000; g.clearRect(0, 0, 400, 300); g.fillRect(Math.min(t, 1) * 300, 100, 50, 50); if (t < 1) requestAnimationFrame(draw); else done = true }; draw() }</script>`
    )
  ),
  "a move on a canvas, over a connection that stalls": Effect.gen(function*() {
    yield* Page.press("a")
    yield* Page.still
    return is(yield* evaluate(() => (globalThis as any).done), true)
  }).pipe(
    on(
      "Canvas",
      `<canvas id="c" width="400" height="300"></canvas><script>const g = c.getContext("2d"); done = false
    onkeydown = () => { const t0 = performance.now(); const draw = () => { const t = (performance.now() - t0) / 1500; g.clearRect(0, 0, 400, 300); g.fillRect(Math.min(t, 1) * 300, 100, 50, 50); if (t < 1) requestAnimationFrame(draw); else done = true }; draw() }</script>`
    ),
    Effect.provide(over(halting))
  ),
  "a page that was given up": Effect.gen(function*() {
    let hangs = false
    const givenUp = (going: Effect.Effect<void, PageError.PageError, Page.Page>) =>
      Effect.gen(function*() {
        const went = yield* Effect.timeoutOption(going, "700 millis")
        const { data } = yield* Page.screenshot
        yield* Page.click(Locator.text("Count"))
        return [Option.isNone(went), yield* Page.textOf(Locator.label("Name")), data[0] === 0xff]
      })
    return yield* Effect.gen(function*() {
      yield* Page.goto(start)
      yield* Page.fill(Locator.label("Name"), "Ada")
      hangs = true
      const ways = [Page.goto(`${start}never`), Page.reload, Page.click(Locator.text("Never"))]
      const stayed = yield* Effect.forEach(ways, givenUp, { concurrency: 1 })
      const count = yield* Page.title
      yield* Page.goto(`${start}next`)
      return is([stayed, count, yield* Page.title], [ways.map(() => [true, "Ada", true]), "3", "Next"])
    }).pipe(
      Browser.onRequest(`${start}never`, Effect.never),
      Browser.onRequest(start, Effect.suspend(() => hangs ? Effect.never : Browser.pass)),
      pages({
        "start.example/": html(
          "0",
          `<label>Name <input></label><button onclick="document.title++">Count</button><a href="/never">Never</a>`
        ),
        "start.example/next": html("Next", "")
      }),
      Effect.timeout("20 seconds")
    )
  }),
  "away from a page that hangs": Effect.gen(function*() {
    const hang = Effect.timeoutOption(Page.click(Locator.text("Count")), "1 second")
    const first = yield* hang
    yield* Page.goto(`${start}next`)
    const title = yield* Page.title
    const second = yield* hang
    yield* Page.back
    return is([first, second].map(Option.isNone), [true, true]) ?? is([title, yield* Page.title], ["Next", "Hangs"])
  }).pipe(
    on("Hangs", `<button onclick="for (;;);">Count</button>`, {
      "start.example/next": html("Next", `<button onclick="for (;;);">Count</button>`)
    }),
    Effect.timeout("30 seconds")
  ),
  "back, where only a frame went elsewhere": Effect.gen(function*() {
    yield* Page.click(Locator.text("Two"))
    yield* Page.waitFor(Locator.text("the second"))
    yield* Page.back
    yield* Page.waitFor(Locator.text("the first"))
    return is(yield* Page.title, "Frames")
  }).pipe(
    on("Frames", `<a href="/two" target="inner">Two</a><iframe name="inner" src="/one"></iframe>`, {
      "start.example/one": html("One", "the first"),
      "start.example/two": html("Two", "the second")
    }),
    Effect.timeout("20 seconds")
  ),
  "notices that are gone before the page is read": Effect.gen(function*() {
    const changes = yield* Change.during(Page.click(Locator.text("Save")))
    return is(changes.map(({ after, kind }) => `${after} ${kind}`).toSorted(), [
      "Folded came and went",
      "Saved came and went"
    ])
  }).pipe(on(
    "Long",
    `<button onclick="tell()">Save</button><div id="folded" hidden>Folded</div>${"<p>A row</p>".repeat(3000)}<script>
    const tell = () => { const notice = Object.assign(document.createElement("div"), { textContent: "Saved" })
      document.body.append(notice); folded.hidden = false; setTimeout(() => { notice.remove(); folded.hidden = true }, 5) }</script>`
  )),
  "guards around acts": Effect.gen(function*() {
    const click = Page.click(Locator.text("Go"))
    const count = evaluate(() => Number(document.title))
    const pictures: Array<number> = []
    const asked: Array<string> = []
    const third = yield* Effect.flip(Effect.repeat(click, { times: 5 }).pipe(budget(2)))
    const two = yield* count
    yield* click.pipe(
      logged,
      audited((jpeg) => Effect.sync(() => pictures.push(jpeg.length))),
      approved((question) =>
        Effect.sync(() => {
          asked.push(question)
          return true
        })
      )
    )
    const no = yield* Effect.flip(click.pipe(approved(() => Effect.succeed(false))))
    const [took] = yield* Effect.timed(click.pipe(slowly))
    return is([
      third.reason._tag,
      two,
      pictures.length,
      asked,
      no.reason._tag,
      Number.parseInt(String(took)) > 1e9,
      yield* count
    ], ["Refused", 2, 1, [`click "Go"`], "Refused", true, 4])
  }).pipe(on("0", `<button onclick="document.title = +document.title + 1">Go</button>`)),
  "a guard that acts itself": Effect.gen(function*() {
    yield* Page.click(Locator.text("Go")).pipe(Act.guard(() => Page.click(Locator.text("First"))))
    return is(yield* Page.title, "firstgo")
  }).pipe(
    on(
      "Guard",
      `<button onclick="document.title = 'first'">First</button><button onclick="document.title += 'go'">Go</button>`
    )
  ),
  "reading by locators": Effect.gen(function*() {
    const items = yield* threeItems
    const [last] = yield* Page.find(lastRow)
    yield* payOverdue
    const paid = yield* Page.title
    const less = yield* Page.text.pipe(withoutAdverts)
    const sum = yield* total("sum")
    yield* noBanner
    const banner = yield* Page.find(Locator.role("button", { name: "Accept all" }))
    const all = yield* Page.text
    return is([
      items.length,
      last && Outline.text({ url: "", title: "", root: last }),
      paid,
      /Buy socks/.test(less),
      /Buy socks/.test(all),
      sum,
      banner.length
    ], [3, "Bill 2\toverdue Pay", "paid 2", false, true, 12.5, 0])
  }).pipe(
    on(
      "Read",
      `<ul></ul><table><tr><td>Bill 1</td><td>paid <button onclick="document.title='paid 1'">Pay</button></td></tr><tr><td>Bill 2</td><td>overdue <button onclick="document.title='paid 2'">Pay</button></td></tr></table>
    <aside>Buy socks</aside><b id="sum">12.5</b><button onclick="this.remove()">Accept all</button><script>let n = 0; const t = setInterval(() => { document.querySelector("ul").innerHTML += "<li>item</li>"; if (++n === 3) clearInterval(t) }, 150)</script>`
    )
  ),
  "or else home": Effect.gen(function*() {
    yield* orElseHome.pipe(Effect.provideService(Page.Patience, "300 millis"))
    return is(yield* Page.title, "Account")
  }).pipe(on("Nothing", "no links", { "shop.example/account": html("Account", "") })),
  "fields of every kind": Effect.gen(function*() {
    yield* Page.fill(Locator.label("Name"), "Zoë 👩‍🚀 李")
    yield* Page.fill(Locator.label("Day"), "2026-05-03")
    yield* Page.fill(Locator.label("Count"), "42")
    yield* Page.fill(Locator.label("Volume"), "70")
    yield* Page.fill(Locator.label("Notes"), "one\ntwo")
    yield* Page.fill(Locator.label("Editor"), "new text")
    yield* Page.fill(Locator.label("Secret"), Redacted.make("hunter2"))
    yield* Page.fill(Locator.role("textbox", { name: "Pin" }), "1234")
    yield* Page.fill(Locator.label("Old"), "")
    yield* Page.select(Locator.label("Country"), "Norway")
    yield* Page.select(Locator.label("Fruit"), "Fig", "Pear")
    yield* Page.check(Locator.label("Agree"))
    yield* Page.check(Locator.label("Agree"))
    yield* Page.check(Locator.label("News"), false)
    yield* Page.check(Locator.label("Blue"))
    const values = yield* evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLInputElement>("input, textarea, select, [contenteditable]"),
        (e) =>
          e.matches("[multiple]")
            ? Array.from((e as never as HTMLSelectElement).selectedOptions, (o) => o.text).join()
            : /checkbox|radio/.test(e.type)
            ? e.checked
            : e.value ?? e.innerText
      )
    )
    const heard = yield* evaluate(() => (globalThis as any).heard)
    const outline = Outline.format(yield* Page.outline)
    if (
      !/textbox "Day" = "2026-05-03"/.test(outline) || !/textbox "Pin" = "••••"/.test(outline) ||
      !/textbox "Editor" = "new text"/.test(outline)
    ) return outline
    return is([values, heard, /hunter2|1234/.test(outline), /"Secret" = "••••"/.test(outline)], [
      [
        "Zoë 👩‍🚀 李",
        "2026-05-03",
        "42",
        "70",
        "one\ntwo",
        "new text",
        "hunter2",
        "1234",
        "",
        "Norway",
        "Fig,Pear",
        true,
        false,
        false,
        true
      ],
      ["day", "volume", "country", "fruit"],
      false,
      true
    ])
  }).pipe(
    on(
      "Form",
      `<form><label>Name <input></label><label>Day <input type="date" name="day"></label><label>Count <input type="number" value="7"></label><label>Volume <input type="range" name="volume"></label>
    <label>Notes <textarea>old</textarea></label><div contenteditable aria-label="Editor">old <b>bold</b></div><label>Secret <input autocomplete="one-time-code"></label><label>Pin <input type="password"></label><label>Old <input value="something"></label>
    <label>Country <select name="country"><option>Sweden</option><option>Norway</option></select></label><label>Fruit <select multiple name="fruit"><option>Apple</option><option>Fig</option><option>Pear</option></select></label>
    <label><input type="checkbox"> Agree</label><label><input type="checkbox" checked> News</label><label><input type="radio" name="c"> Red</label><label><input type="radio" name="c"> Blue</label></form>
    <script>heard = []; onchange = (e) => { if (e.target.name && e.target.name !== "c") heard.push(e.target.name) }</script>`
    )
  ),
  "a box counts as ticked once it is": Effect.gen(function*() {
    yield* Page.check(Locator.label("Later"))
    yield* Page.check(Locator.label("Done"))
    const errors = yield* Effect.forEach(
      [Page.check(Locator.label("Kept")), Page.check(Locator.label("Post"), false)],
      Effect.flip,
      { concurrency: 1 }
    ).pipe(Effect.provideService(Page.Patience, "300 millis"))
    return is(errors.map(({ message, reachedPage }) => [message, reachedPage]), [
      [`Couldn't tick it: checkbox "Kept" is as it was, though it was pressed.`, true],
      [`Couldn't clear it: radio "Post" is another kind of element.`, false]
    ])
  }).pipe(on(
    "Boxes",
    `<label><input type="checkbox" onclick="return false"> Kept</label><label><input type="radio" checked> Post</label>
    <div role="switch" aria-checked="false" aria-label="Later"
      onclick="setTimeout(() => this.ariaChecked = 'true', 400)">Off</div>
    <label><input type="checkbox" onclick="this.closest('label').remove()"> Done</label>`
  )),
  "a field in a row, by the head of its column": Effect.gen(function*() {
    const row = Locator.role("row").pipe(Locator.showing("Widget"))
    yield* Page.fill(Locator.label("Quantity Widget").pipe(Locator.inside(row)), "3")
    yield* Page.fill(Locator.role("textbox", { name: /^Price/ }).pipe(Locator.inside(row)), "4")
    return is(yield* evaluate(() => Array.from(document.querySelectorAll("input"), ({ value }) => value)), ["3", "4"])
  }).pipe(on(
    "Stock",
    `<table><tr><th>Name</th><th id="q">Quantity</th><th id="p">Price</th></tr>
    <tr><td id="w">Widget</td><td><input aria-labelledby="q w"></td><td><input aria-labelledby="p w"></td></tr></table>`
  )),
  "a page is read once all of it has come": Effect.gen(function*() {
    yield* Page.goto(start)
    yield* Page.click(Locator.text("Go"))
    return is(yield* Page.text, "All of it")
  }).pipe(
    Browser.onRequest("*/slow.js", Effect.delay(Effect.succeed(HttpServerResponse.empty()), "1500 millis")),
    pages({
      "start.example/": html("Start", `<a href="/next">Go</a>`),
      "start.example/next": HttpServerResponse.html(`<!doctype html><script src="/slow.js"></script><p>All of it</p>`)
    })
  ),
  "what a page shows again after it loaded itself anew isn't gone": Effect.suspend(() => {
    let times = 0
    return Effect.gen(function*() {
      yield* Page.goto(start)
      yield* Page.waitFor(Locator.text("Processing"))
      yield* Page.waitForGone(Locator.text("Processing"))
      return is([yield* Page.text, times], ["Paid", 3])
    }).pipe(
      Effect.provideService(Page.Ready, Effect.void),
      Browser.onRequest("*/slow.js", Effect.delay(Effect.succeed(HttpServerResponse.empty()), "300 millis")),
      Browser.onRequest(start, () =>
        Effect.sync(() => {
          const body = ++times < 3
            ? "<p>Processing</p><script>setTimeout(() => location.reload(), 700)</script>"
            : "<p>Paid</p>"
          return HttpServerResponse.html(`<!doctype html><script src="/slow.js"></script>${body}`)
        }))
    )
  }),
  "secrets, written and saved": Effect.gen(function*() {
    const said: Array<string> = []
    yield* Effect.gen(function*() {
      yield* Page.fill(Locator.label("New"), "hunter2")
      yield* Page.fill(Locator.label("Card"), "4111 1111 1111 1111")
      yield* Page.fill(Locator.label("Dots"), "swordfish")
      yield* Page.click(Locator.role("button", { name: "Show" }))
      yield* Page.click(Locator.label("Saved"))
      yield* Page.type("tail")
    }).pipe(Act.guard((act) => Effect.sync(() => void said.push(Act.format(act)))))
    said.push(Outline.format(yield* Page.outline))
    const held = yield* evaluate(() => Array.from(document.querySelectorAll("input"), ({ value }) => value))
    held[3] = held[3]!.replace("tail", "") // it goes where the click put the cursor
    const leaked = said.join("\n").match(/hunter2|4111|swordfish|opensesame|tail/)
    return leaked ? said.join("\n") : is(held, ["hunter2", "4111 1111 1111 1111", "swordfish", "opensesame"])
  }).pipe(
    on(
      "Secrets",
      `<label>New <input type="password"></label><label>Card <input autocomplete="cc-number"></label><label>Dots <input style="-webkit-text-security:disc"></label>
    <label>Saved <input id="saved" type="password" value="opensesame"></label><button onclick="saved.type = 'text'">Show</button>`
    )
  ),
  "a page that changes while a guard decides": Effect.gen(function*() {
    const slowly = Act.guard(() => Effect.sleep("600 millis"))
    const dearer = evaluate(() => {
      document.querySelector("button")!.textContent = "Pay €1000"
    })
    const wrong = yield* Page.click(Locator.testId("pay")).pipe(
      Act.guard((act) => "element" in act && act.element.name === "Pay €10" ? dearer : Act.refuse("Too dear.")),
      slowly,
      Effect.flip
    )
    // The price beside it moves, and the row is drawn anew.
    const drawn = evaluate(() => (globalThis as any).draw())
    yield* Page.click(Locator.role("button", { name: "Buy" })).pipe(Act.guard(() => drawn), slowly)
    const { message } = wrong
    return is([message, wrong.reachedPage, yield* Page.title], [
      `Couldn't click "Pay €1000": Too dear.`,
      false,
      "bought"
    ])
  }).pipe(
    on(
      "Live",
      `<button data-testid="pay" onclick="document.title = 'paid'">Pay €10</button><table><tbody id="rows"></tbody></table><script>
    let price = 64000
    draw = () => { rows.innerHTML = "<tr><td>Coin</td><td>" + (price += 1.5).toFixed(2) + "</td><td><button onclick=\\"document.title = 'bought'\\">Buy</button></td></tr>" }
    draw()</script>`
    )
  ),
  "what a guard let pass changes under the pointer, or right away": Effect.gen(function*() {
    const passes = Act.guard(() => Effect.void)
    /** What a guard judges, which lets only the first of these pass. */
    const judged = <A, E extends Error>(act: Effect.Effect<A, E, Page.Page>) => {
      const all: Array<string> = []
      const judging = Act.guard(act, (act) => {
        const { leadsTo = "", name } = act._tag === "Click" || act._tag === "Press" ? act.element : { name: "" }
        return all.push(`${name} ${leadsTo}`) === 1 ? Effect.void : Act.refuse("Not that.")
      })
      return Effect.as(Effect.flip(judging), all)
    }
    const link = yield* judged(Page.click(Locator.text("Terms")))
    const button = yield* judged(Page.click(Locator.role("button", { name: /Cancel|Order/ })))
    const point = yield* judged(Page.click({ x: 50, y: 150 }))
    yield* Page.click(Locator.label("Search"))
    const change = evaluate(() => document.forms[0]!.setAttribute("action", "/buy"))
    const enter = yield* judged(Page.press("Enter").pipe(Act.guard(() => change)))
    const none = yield* Page.title
    yield* Page.click(Locator.role("link", { name: "Ada" })).pipe(passes)
    yield* Page.click(Locator.role("button", { name: "Open" })).pipe(passes)
    return is([link, button, point, enter, none, yield* Page.title], [
      ["Terms https://start.example/terms", "Terms https://start.example/buy"],
      ["Cancel ", "Order "],
      ["Low ", "High "],
      ["Search https://start.example/find", "Search https://start.example/buy"],
      "Hover",
      "Hover link open"
    ])
  }).pipe(on(
    "Hover",
    `<style>button, a { display: block; height: 20px } li button.more { display: none } li:hover button.more, a:hover i { display: inline } i { display: none }</style>
    <a href="/terms" onmouseover="this.href = '/buy'" onclick="document.title += ' terms'; return false">Terms</a>
    <button onmouseover="this.textContent = 'Order'" onclick="document.title += ' order'">Cancel</button>
    <button style="position:absolute;left:0;top:140px;width:100px" onmouseover="this.textContent = 'High'" onclick="document.title += ' high'"><i></i>Low</button>
    <form action="/find"><input aria-label="Search"></form>
    <ul><li><a href="#ada" onclick="document.title += ' link'">Ada <i>now</i></a><button class="more">Edit</button><button style="display:inline" onclick="document.title += ' open'">Open</button></li></ul>`
  )),
  "what a guard hears of a point": Effect.gen(function*() {
    const heard: Array<string> = []
    const ask = Act.guard((act) => {
      if (act._tag === "Click") {
        const { at, isTicked, leadsTo, name, role } = act.element
        heard.push(`${role} ${name} ${leadsTo ?? ""} ${isTicked ?? ""}${at === undefined ? " beside" : ""}`)
      }
      return Effect.void
    })
    for (const y of [10, 40, 70, 100, 130]) yield* Page.click({ x: 10, y }).pipe(ask)
    return is([heard, yield* Page.title], [[
      "button Delete  ",
      "link Next one https://start.example/#next ",
      "checkbox Agree  false beside",
      "option Oslo  ",
      "paragraph Only words  "
    ], "Points delete agree"])
  }).pipe(on(
    "Points",
    `<style>body > * { position: absolute; left: 0; margin: 0; width: 200px; height: 20px }</style>
    <button style="top:0;text-align:left" aria-label="Delete" onclick="document.title += ' delete'"><svg width="20" height="16"><rect width="20" height="16"/></svg></button>
    <a style="top:30px" href="#next"><span><b>Next</b> one</span></a>
    <label style="top:60px"><span>Agree</span> <input type="checkbox" style="margin-left:100px" onchange="document.title += ' agree'"></label>
    <ul role="listbox" aria-label="City" style="top:90px;padding:0"><li role="option"><i>Oslo</i></li></ul>
    <p style="top:120px">Only words</p>`
  )),
  "typing with the cursor on a control": Effect.gen(function*() {
    const all: Array<string> = []
    for (const name of ["Delete all", "Agree", "More", "Link"]) {
      yield* Page.click(Locator.testId(name))
      yield* evaluate(() => (globalThis as any).log.splice(0))
      all.push((yield* Effect.flip(Page.type("a b"))).message)
      yield* Page.type("ab")
    }
    return is([all, yield* evaluate(() => (globalThis as any).log)], [[
      `Couldn't type "a b": button "Delete all" is another kind of element.`,
      `Couldn't type "a b": checkbox "Agree" is another kind of element.`,
      `Couldn't type "a b": button "More" is another kind of element.`,
      `Couldn't type "a b": link "Link" is another kind of element.`
    ], ["a", "b"]])
  }).pipe(
    on(
      "Controls",
      `<button data-testid="Delete all">Delete all</button><label><input type="checkbox" data-testid="Agree"> Agree</label><details><summary data-testid="More">More</summary>x</details>
    <a href="#x" data-testid="Link">Link</a><script>log = []; onclick = () => log.push("click"); onkeydown = (e) => log.push(e.key)</script>`
    )
  ),
  "why an act can't be": Effect.gen(function*() {
    const why = (act: Effect.Effect<void, any, Page.Page>) =>
      act.pipe(Effect.flip, Effect.map((error) => error.message as string))
    const all = yield* Effect.all([
      why(Page.click(Locator.text("Off"))),
      why(Page.click(Locator.text("Same"))),
      why(Page.click(Locator.text("Under"))),
      why(Page.fill(Locator.text("Off"), "x")),
      why(Page.click(Locator.role("button", { name: "Offf" }))),
      why(Page.select(Locator.label("Country"), "Narnia"))
    ], { concurrency: 1 }).pipe(Effect.provideService(Page.Patience, "400 millis"))
    return is(all, [
      `Couldn't click "Off": button "Off" is disabled.`,
      `Couldn't click text "Same": several elements match text "Same": link "Same", link "Same".`,
      `Couldn't click "Under": button "Under" is covered by div "Over all".`,
      `Couldn't fill "Off" with "x": button "Off" is another kind of element.`,
      `Couldn't click role "button", name "Offf": nothing matches role "button", name "Offf". The nearest: button "Off", button "Under".`,
      `Couldn't select "Narnia" in "Country": nothing matches the option "Narnia". The nearest: Sweden, Norway.`
    ])
  }).pipe(
    on(
      "Why",
      `<button disabled>Off</button> <a href="#a">Same</a> <a href="#b">Same</a> <label>Country <select><option>Sweden</option><option>Norway</option></select></label>
    <div style="position:relative;width:200px;height:50px"><button>Under</button><div style="position:absolute;inset:0">Over all</div></div>`
    )
  ),
  "out of view, moving, late": Effect.gen(function*() {
    yield* Page.click(Locator.text("Far"))
    yield* Page.click(Locator.text("Moving"))
    yield* Page.click(Locator.text("Late"))
    return is(yield* Page.title, "Far Moving Late")
  }).pipe(
    on(
      "",
      `<div style="height:3000px"></div><button>Far</button><button style="position:relative;transition:left .8s linear;left:0">Moving</button>
    <script>const [far, moving] = document.querySelectorAll("button"); const say = (e) => document.title = (document.title + " " + e.target.textContent).trim(); far.onclick = (e) => { say(e); moving.style.left = "400px" }; moving.onclick = say
    setTimeout(() => { const b = document.createElement("button"); b.textContent = "Late"; b.onclick = say; document.body.prepend(b) }, 1500)</script>`
    )
  ),
  "a press gets to what it is for, or to nothing": Effect.gen(function*() {
    const click = Effect.match(Page.click(Locator.text("Here")), {
      onFailure: ({ message }) => message,
      onSuccess: () => "done"
    })
    const all = yield* Effect.forEach(Array.from({ length: 20 }), () => click, { concurrency: 1 })
    const done = all.filter((what) => what === "done").length
    const others = all.filter((what) => !["done", `Couldn't click "Here": button "Here" is moving.`].includes(what))
    // On a computer that is very busy, some give up.
    return is([
      done > 0,
      others,
      yield* evaluate(() => (globalThis as any).got),
      yield* evaluate(() => (globalThis as any).strays)
    ], [true, [], done, []])
  }).pipe(
    Effect.provideService(Page.Patience, "2 seconds"),
    on(
      "Swaps",
      `<style>button, b, b * {position:absolute;top:20px;width:120px;height:30px} b * {top:0}</style><main style="display:block;height:300px"><button>Here</button><b></b></main>
    <script>const [here] = document.getElementsByTagName("button"), [other] = document.getElementsByTagName("b"); got = 0; strays = []; let i = 0
    const kinds = ['<button>Delete</button>', '<a href="#gone">Link</a>', "<select><option>1</select>", '<input type="checkbox">', "<input>"]
    here.onpointerdown = () => got++
    for (const t of ["pointerdown", "mousedown", "click", "focusin", "change"]) addEventListener(t, (e) => e.target === here || t === "click" && e.target.contains(here) || strays.push(t + " " + e.target.localName)) // where they swap between a press and its release, the click is of what holds both
    const swap = () => { const left = here.style.left !== "0px"; here.style.left = left ? "0px" : "300px"; other.style.left = left ? "300px" : "0px"; if (left) other.innerHTML = kinds[i++ % 5]; setTimeout(swap, 45 + 40 * Math.random()) }; swap() // unevenly, or it could keep step with the frames</script>`
    )
  ),
  "a press that moves what it presses": Effect.gen(function*() {
    yield* Page.fill(Locator.label("Email"), "x")
    yield* Page.click(Locator.text("Submit"))
    yield* Page.fill(Locator.label("Email"), "y")
    yield* Page.click(Locator.text("Terms"), { count: 2 })
    return is(yield* evaluate(() => (globalThis as any).got), [
      "click Submit",
      "click Terms",
      "click Terms",
      "dblclick Terms"
    ])
  }).pipe(on(
    "",
    `<label>Email <input></label><p style="margin:0"></p><button>Submit</button> <a href="#terms">Terms</a>
    <script>got = []; const [field] = document.getElementsByTagName("input"), [said] = document.getElementsByTagName("p")
    field.onblur = () => said.style.height = "60px"; field.onfocus = () => said.style.height = "0"
    for (const t of ["click", "dblclick"]) addEventListener(t, (e) => e.target === field || got.push(t + " " + e.target.textContent))</script>`
  )),
  "no patience, and no end of it": Effect.gen(function*() {
    const late = Page.click(Locator.text("Late"))
    const { message } = yield* late.pipe(Effect.provideService(Page.Patience, 0), Effect.flip)
    yield* Page.click(Locator.text("Now")).pipe(Effect.provideService(Page.Patience, 0))
    yield* late.pipe(Effect.provideService(Page.Patience, Duration.infinity))
    return is([message, yield* Page.title], [`Couldn't click "Late": button "Late" is disabled.`, "Now Late"])
  }).pipe(on(
    "",
    `<button>Now</button><button disabled>Late</button><script>const [now, late] = document.getElementsByTagName("button")
    onclick = (e) => document.title = (document.title + " " + e.target.textContent).trim(); now.onclick = () => setTimeout(() => late.disabled = false, 700)</script>`
  )),
  "what the page draws anew, and what never holds still": Effect.gen(function*() {
    yield* Page.click(Locator.text("Two"))
    yield* Page.click(Locator.role("button", { name: "Often" }))
    yield* Page.click(Locator.text("Beat"))
    yield* Page.click(Locator.text("Run"))
    return is(yield* Page.title, "Two Often Beat Run")
  }).pipe(on(
    "",
    `<style>@keyframes beat{50%{transform:scale(1.2)}}@keyframes run{to{transform:translateX(600px)}}</style><ul></ul><div></div><button style="animation:beat .6s infinite">Beat</button><br><button style="animation:run 4s linear infinite">Run</button>
    <script>onclick = (e) => document.title = (document.title + " " + e.target.textContent).trim(); const [ul] = document.getElementsByTagName("ul"), [div] = document.getElementsByTagName("div"); let over
    const draw = () => { ul.innerHTML = ["One", "Two", "Three"].map((t) => "<li" + (t === over ? " style='color:red'" : "") + ">" + t).join("") }; draw(); ul.onmouseover = (e) => { if (e.target.textContent !== over) { over = e.target.textContent; draw() } }
    setInterval(() => { div.innerHTML = Math.random() + " <button>Often</button>" }, 60)</script>`
  )),
  "drawn anew while it is pressed": Effect.gen(function*() {
    const again = Locator.role("button", { name: "Again" })
    yield* Page.click(again, { count: 2 })
    yield* Page.click(again)
    yield* Page.fill(Locator.label("Email"), "x")
    const { isRetryable, message } = yield* Effect.flip(Page.click(Locator.text("Send")))
    const before = yield* Page.title
    yield* Page.click(Locator.text("Send"))
    return is([yield* evaluate(() => (globalThis as any).got), message, isRetryable, before, yield* Page.title], [
      3,
      `Couldn't click "Send": the page put another in place of button "Send" meanwhile, so this may have done nothing.`,
      false,
      "",
      "Sent"
    ])
  }).pipe(
    on( // the first is drawn anew as soon as the page gets to it after a press, the second when the field loses the cursor
      "",
      `<i></i><label>Email <input></label><p></p><script>got = 0; const { port1, port2 } = new MessageChannel(), [i] = document.getElementsByTagName("i"), [p] = document.getElementsByTagName("p"), [field] = document.getElementsByTagName("input")
    const draw = () => { i.innerHTML = "<button onclick='got++'>Again</button>" }; draw(); port1.onmessage = draw; i.onpointerdown = () => port2.postMessage(0)
    const form = () => { p.innerHTML = "<button>Send</button>"; p.firstChild.onclick = () => { document.title = "Sent" } }; form(); field.onblur = form</script>`
    ),
    Effect.provide(over(stalling((message) => /mouse(Pressed|Released)/.test(message) ? 30 : 0)))
  ),
  "a guard whose last look takes long": Effect.suspend(() => {
    let wait = 0
    // That look ends with a question for the page's address.
    const slow = stalling((message) => {
      if (!message.includes(`"location.href"`)) return 0
      const now = wait
      wait = 0
      return now
    })
    const passes = Act.guard(() =>
      Effect.sync(() => {
        wait = 1200
      })
    )
    return Effect.gen(function*() {
      yield* Page.click(Locator.text("Here")).pipe(passes)
      return is(yield* evaluate(() => (globalThis as any).got), ["Here"])
    }).pipe(
      on(
        "",
        `<style>button{position:absolute;top:20px;left:0;width:120px;height:30px}</style><button>Here</button><button style="left:300px">Delete</button>
    <script>got = []; onclick = (e) => got.push(e.target.textContent); const [here, other] = document.getElementsByTagName("button")
    here.addEventListener("mouseenter", () => setTimeout(() => { here.style.left = "300px"; other.style.left = "0" }, 300), { once: true })</script>`
      ),
      Effect.provide(over(slow))
    )
  }),
  "what comes to a point right before the press": Effect.gen(function*() {
    const heard: Array<string> = []
    const click = (x: number) =>
      Page.click({ x, y: 35 }).pipe(Act.guard((act) =>
        Effect.suspend(() => {
          const name = "element" in act ? act.element.name : ""
          heard.push(name)
          return name === "Delete" ? Act.refuse("it deletes") : Effect.void
        })
      ))
    const refused = [yield* Effect.flip(click(60)), yield* Effect.flip(click(360))]
    yield* Page.click({ x: 600, y: 300 })
    return is([heard, refused.map(({ reason }) => reason._tag), yield* evaluate(() => (globalThis as any).got)], [
      ["Keep", "Delete", "", "Delete"],
      ["Refused", "Refused"],
      ["html"]
    ])
  }).pipe(
    on( // it comes in place of a button, and where there was nothing
      "",
      `<style>div{position:absolute;top:20px;left:0;width:120px;height:30px} button{width:100%;height:100%}</style><div><button>Keep</button></div><div style="left:300px"></div>
    <script>got = []; onclick = (e) => got.push(e.target.localName)
    for (const div of document.querySelectorAll("div")) div.addEventListener("mouseenter", () => setTimeout(() => { div.innerHTML = "<button>Delete</button>" }, 100), { once: true })</script>`
    ),
    Effect.provide(over(stalling((message) => message.includes("mousePressed") ? 500 : 0)))
  ),
  "a text comes in keys, and a long one or a line break without": Effect.gen(function*() {
    yield* Page.fill(Locator.label("City"), "Os (é)")
    yield* Page.fill(Locator.label("City"), "Os")
    yield* Page.fill(Locator.label("Notes"), "a\nb")
    yield* Page.fill(Locator.label("Long"), "word ".repeat(40))
    const [heard, matches, ...values] = yield* evaluate(() => [
      (globalThis as any).heard.join(", "),
      document.querySelector("ul")!.textContent,
      ...Array.from(document.querySelectorAll<HTMLInputElement>("input, textarea"), ({ value }) => value)
    ])
    return is([heard, matches, values], [
      "KeyO 79, KeyS 83, Space 32, Digit9 57, Digit0 48, KeyO 79, KeyS 83, KeyA 65, KeyB 66",
      "Oslo Osaka ",
      ["Os", "a\nb", "word ".repeat(40)]
    ])
  }).pipe(on(
    "",
    `<label>City <input id="city"></label><ul id="list"></ul><form><label>Notes <textarea></textarea></label></form><label>Long <input></label>
    <script>heard = []; onkeydown = (e) => { heard.push(e.code + " " + e.keyCode) }
    city.onkeyup = () => { list.innerHTML = ["Oslo", "Bergen", "Osaka"].filter((name) => name.startsWith(city.value)).map((name) => "<li>" + name + " ").join("") }</script>`
  )),
  "a code in a row of boxes for one digit each": Effect.gen(function*() {
    yield* Page.fill(Locator.label("Now 1"), Redacted.make("123456"))
    yield* Page.fill(Locator.label("Later 1"), "123456")
    yield* Page.fill(Locator.label("Anew 1"), "123456")
    yield* Page.fill(Locator.label("Shown 1"), Redacted.make("123456")).pipe(steadyTyping)
    const rows = yield* evaluate(() =>
      Array.from(
        document.querySelectorAll("p"),
        (row) => Array.from(row.querySelectorAll("input"), ({ value }) => value).join(" ")
      )
    )
    const leaked = Outline.format(yield* Page.outline).match(/"(Now|Shown) \d" = "\d/)
    return is([rows, leaked], [Array(4).fill("1 2 3 4 5 6"), null])
  }).pipe(on( // the cursor goes on at once, a little later, as all boxes are drawn anew, and at once again
    "",
    `<p></p><p></p><p></p><p></p><script>const held = ["", "", "", "", "", ""]
    for (const [row, name] of ["Now", "Later", "Anew", "Shown"].entries()) { const p = document.querySelectorAll("p")[row]
      const draw = () => { p.innerHTML = held.map((digit, i) => '<input maxlength="1" size="1" aria-label="' + name + " " + (i + 1) + '" value="' + (name === "Anew" ? digit : "") + '"' + (i === 0 ? ' autocomplete="one-time-code">' : ">")).join("") }; draw()
      p.oninput = ({ target }) => { const i = [...p.children].indexOf(target); if (name === "Anew") { held[i] = target.value; draw() }
        const next = () => p.children[i + 1]?.focus(); if (name === "Later") setTimeout(next, 60); else next() } }</script>`
  )),
  "a text goes to its field, or nowhere": Effect.gen(function*() {
    yield* Page.fill(Locator.label("Anew"), "Ada")
    const why = (field: string, text: string | Redacted.Redacted) =>
      Page.fill(Locator.label(field), text).pipe(
        Effect.flip,
        Effect.map(({ isRetryable, message }) => [message.replace(/^.*?: /, ""), isRetryable])
      )
    const said = [yield* why("Away", "Ada"), yield* why("Away", Redacted.make("hunter2")), yield* why("Taken", "Ada")]
    const values = yield* evaluate(() => Array.from(document.querySelectorAll("input"), ({ value }) => value))
    return is([said, values], [[
      [`textbox "Away" is moving.`, true],
      [`textbox "Away" is moving.`, true],
      [`nothing matches label "Taken".`, true]
    ], ["", "", "Ada", ""]])
  }).pipe(
    Effect.provideService(Page.Patience, "400 millis"),
    on( // as a field gets the cursor, the page gives that to another, draws it anew once, or puts another in its place
      "",
      `<label>Else <input></label><p><label>Away <input type="password"></label></p><p></p><p></p><script>const [other] = document.getElementsByTagName("input"), [away, anew, taken] = document.getElementsByTagName("p")
    const draw = (p, name) => { p.innerHTML = "<label>" + name + " <input></label>" }; draw(anew, "Anew"); draw(taken, "Taken")
    away.addEventListener("focusin", () => other.focus()); anew.addEventListener("focusin", () => draw(anew, "Anew"), { once: true })
    taken.addEventListener("focusin", () => { draw(taken, "Zip"); taken.querySelector("input").focus() }, { once: true })</script>`
    )
  ),
  "a field that is drawn anew while it is filled": Effect.gen(function*() {
    yield* Page.fill(Locator.label("Once"), "Ada")
    const { isRetryable, message } = yield* Effect.flip(Page.fill(Locator.label("At last"), "Ada Lovelace"))
    return is([yield* Page.textOf(Locator.label("Once")), message, isRetryable], [
      "Ada",
      `Couldn't fill "At last" with "Ada Lovelace": the page put another in place of textbox "At last" meanwhile, so this may have done nothing.`,
      false
    ])
  }).pipe(on(
    "",
    `<p></p><p></p><script>const [once, last] = document.getElementsByTagName("p"); const draw = (p, name) => { p.innerHTML = "<label>" + name + " <input></label>" }
    draw(once, "Once"); draw(last, "At last"); once.addEventListener("input", () => requestAnimationFrame(() => draw(once, "Once")), { once: true })
    last.oninput = ({ target }) => { if (target.value === "Ada Lovelace") requestAnimationFrame(() => draw(last, "At last")) }</script>`
  )),
  "a page that goes on while a text is typed": Effect.gen(function*() {
    const goesOn = Effect.fnUntraced(function*(fill: Effect.Effect<void, PageError.PageError, Page.Page>) {
      yield* Page.goto(start)
      const { message } = yield* Effect.flip(fill)
      yield* Page.waitFor(Locator.text("Buy"))
      return [message.replace(/^.*?: /, ""), yield* evaluate(() => [document.title, (globalThis as any).heard])]
    })
    const said = (name: string) =>
      `the page put another in place of textbox "${name}" meanwhile, so this may have done nothing.`
    return is([
      yield* goesOn(Page.fill(Locator.label("First"), "one two")),
      yield* goesOn(Page.fill(Locator.label("Third"), "one two three").pipe(steadyTyping))
    ], [[said("First"), ["Next", []]], [said("Third"), ["Next", []]]])
  }).pipe(on(
    "",
    `<label>First <input></label><label>Third <input></label><script>const [first, third] = document.getElementsByTagName("input"); const go = () => { location.href = "/next" }
    first.oninput = go; third.oninput = () => { if (third.value.length === 3) go() }</script>`,
    {
      "start.example/next": html(
        "Next",
        `<script>heard = []; for (const type of ["keydown", "click"]) addEventListener(type, (e) => heard.push(type + " " + e.key))</script><button autofocus>Buy</button>`
      )
    }
  )),
  "typing keeps its pace, however far away Chrome is": Effect.gen(function*() {
    yield* Page.fill(Locator.label("Name"), "ten letter").pipe(steadyTyping)
    const [value, took] = yield* evaluate(() => {
      const heard: Array<number> = (globalThis as any).heard
      return [document.querySelector("input")!.value, heard.at(-1)! - heard[0]!] as const
    })
    return value === "ten letter" && took > 400 && took < 1500 ? undefined : `${value} took ${took} ms`
  }).pipe(
    on(
      "",
      `<label>Name <input></label><script>heard = []; onkeydown = () => { heard.push(performance.now()) }</script>`
    ),
    Effect.provide(over(faraway))
  ),
  "a drag that is given up": Effect.gen(function*() {
    /** Drags something over the bin, and gives up there. */
    const givenUp = Effect.fnUntraced(function*(name: string) {
      const there = yield* Deferred.make<void>()
      let ways = 0
      const way: Presentation.Way = (_, { height, width, x, y }) => {
        const middle = Stream.succeed({ x: x + width / 2, y: y + height / 2 })
        const stays = Stream.fromEffect(Effect.andThen(Deferred.succeed(there, undefined), Effect.never))
        return ++ways === 1 ? middle : Stream.concat(middle, stays)
      }
      const dragging = yield* Page.drag(Locator.text(name), Locator.text("Bin")).pipe(
        Effect.provideService(Presentation.Path, way),
        Effect.forkChild
      )
      yield* Deferred.await(there)
      yield* Fiber.interrupt(dragging)
      yield* Page.click(Locator.text("Go"))
    })
    yield* givenUp("Card")
    yield* givenUp("Knob")
    const { message } = yield* Effect.flip(Page.drag(Locator.text("Last"), Locator.text("Gone")))
    yield* Page.click(Locator.text("Go"))
    return is([yield* evaluate(() => (globalThis as any).got.join(", ")), message], [
      "dragstart Card, dragend Card, click Go, mousedown Knob, mouseup, click Go, dragstart Last, dragend Last, click Go",
      `Couldn't drag "Last" to "Gone": paragraph "Gone" is hidden.`
    ])
  }).pipe(on(
    "",
    `<p draggable="true">Card</p><p id="knob" style="user-select:none">Knob</p><p draggable="true" id="last">Last</p><p id="bin">Bin</p><p id="gone">Gone</p><button>Go</button><script>got = []; const say = (e) => got.push((e.type + " " + (e.target.textContent ?? "")).trim())
    for (const type of ["dragstart", "dragend", "drop"]) addEventListener(type, say); bin.ondragover = (e) => e.preventDefault(); last.ondragstart = () => gone.remove(); document.querySelector("button").onclick = say
    let isHeld = false; knob.onmousedown = (e) => { isHeld = true; say(e) }; addEventListener("mouseup", (e) => { if (isHeld) got.push(e.target === bin ? "dropped" : "mouseup"); isHeld = false })</script>`
  )),
  "a point outside of the window": Effect.gen(function*() {
    const knob = Locator.text("Knob")
    const said = yield* Effect.forEach(
      [
        Page.click({ x: 5000, y: 10 }),
        Page.hover({ x: 10, y: -5 }),
        Page.fill({ x: -1, y: 10 }, "x"),
        Page.scroll({ y: 100, over: { x: 10, y: 5000 } }),
        Page.drag(knob, { x: 5000, y: 10 }),
        Page.drag({ x: 10, y: 5000 }, knob)
      ],
      (act) => Effect.map(Effect.flip(act), (error) => `${error.message} ${error.reachedPage}`),
      { concurrency: 1 }
    )
    return is([said, yield* evaluate(() => (globalThis as any).got)], [
      [
        "Couldn't click the point 5000, 10: the point 5000, 10 is hidden. false",
        "Couldn't hover the point 10, -5: the point 10, -5 is hidden. false",
        "Couldn't fill the point -1, 10: the point -1, 10 is hidden. false",
        "Couldn't scroll the point 10, 5000: the point 10, 5000 is hidden. false",
        `Couldn't drag text "Knob" to the point 5000, 10: the point 5000, 10 is hidden. false`,
        `Couldn't drag the point 10, 5000 to text "Knob": the point 10, 5000 is hidden. false`
      ],
      []
    ])
  }).pipe(on(
    "",
    `<p>Knob</p><div style="height:9000px"></div><script>got = []; for (const type of ["mousemove", "mousedown", "wheel", "keydown"]) addEventListener(type, () => got.push(type))</script>`
  )),
  "a walk, by points of a picture that has another size": Effect.gen(function*() {
    const draw = Effect.gen(function*() {
      yield* Page.click({ x: 60, y: 45 })
      yield* Page.drag({ x: 110, y: 70 }, { x: 160, y: 95 })
    })
    const [, walk] = yield* Walk.record(draw)
    yield* evaluate(() => {
      const [canvas] = document.getElementsByTagName("canvas")
      canvas!.style.cssText = "position:absolute;left:300px;top:2000px;width:400px;height:200px"
      ;(globalThis as any).got = []
    })
    yield* Walk.replay(walk)
    const again = yield* evaluate(() => (globalThis as any).got)
    yield* evaluate(() => document.querySelector("canvas")!.setAttribute("aria-label", "Another"))
    const { left, message } = yield* Effect.flip(Walk.replay(walk)).pipe(Effect.provideService(Page.Patience, 0))
    return is([again, left.length, message.includes(`nothing matches img "Board"`)], [
      ["down 25% 25%", "up 25% 25%", "down 50% 50%", "up 75% 75%"],
      2,
      true
    ])
  }).pipe(on(
    "",
    `<canvas role="img" aria-label="Board" style="position:absolute;left:10px;top:20px;width:200px;height:100px"></canvas>
    <script>got = []; const [canvas] = document.getElementsByTagName("canvas"); for (const type of ["down", "up"]) canvas.addEventListener("mouse" + type, (e) => { const b = canvas.getBoundingClientRect()
      got.push(type + [(e.clientX - b.x) / b.width, (e.clientY - b.y) / b.height].map((x) => " " + Math.round(100 * x) + "%").join("")) })</script>`
  )),
  "a walk waits for what each act leads to": Effect.gen(function*() {
    const next = Page.click(Locator.role("button", { name: "Next" }))
    const at = (step: number) => Page.waitFor(Locator.text(`Step ${step}`))
    const [, walk] = yield* Walk.record(Effect.gen(function*() {
      yield* Page.goto(start)
      yield* Effect.andThen(next, at(2))
      yield* Effect.andThen(next, at(3))
    }))
    yield* Walk.replay(walk)
    return is(yield* evaluate(() => (globalThis as any).got), ["1", "2"])
  }).pipe(on(
    "",
    `<p>Step 1</p><button>Next</button><script>got = []; let step = 1; const [p] = document.getElementsByTagName("p"), [b] = document.getElementsByTagName("button")
    b.onclick = () => { got.push("" + step); setTimeout(() => { p.textContent = "Step " + ++step; p.after(document.createElement("hr"), "Now " + step) }, 200) }</script>`
  )),
  "a walk through a window that closes itself": Effect.gen(function*() {
    const button = (name: string) => Page.click(Locator.role("button", { name }))
    const signIn = Effect.gen(function*() {
      yield* Page.goto(start)
      yield* Effect.andThen(Page.fill(Locator.label("Name"), "Ada"), button("Allow")).pipe(
        Effect.provide(Page.layerOpenedBy(button("Sign in")))
      )
      yield* button("Go on")
    })
    const [, walk] = yield* Walk.record(signIn)
    yield* Walk.replay(walk, { Name: "Bob" })
    return is([walk.map(({ tab }) => tab), yield* Page.title], [[0, 0, 1, 1, 0], "Bob goes on"])
  }).pipe(on(
    "",
    `<button onclick="window.open('/window')">Sign in</button><script>signedIn = (name) => { const on = document.body.appendChild(document.createElement("button"))
    on.textContent = "Go on"; on.onclick = () => { document.title = name + " goes on" } }</script>`,
    {
      "start.example/window": html(
        "Window",
        `<label>Name <input></label><button onclick="opener.signedIn(document.querySelector('input').value); window.close()">Allow</button>`
      )
    }
  )),
  "out of view: a drop, and the wheel": Effect.gen(function*() {
    yield* Page.drag(Locator.text("Card"), Locator.testId("done"))
    yield* Page.drag(Locator.text("Knob"), Locator.testId("end"))
    yield* Page.scroll({ y: 120, over: Locator.testId("list") })
    return is(
      [yield* Page.title, yield* evaluate(() => document.querySelector("[data-testid=list]")!.scrollTop)],
      ["card dropped, knob at end", 120]
    )
  }).pipe(on(
    "",
    `<div draggable="true" ondragstart="event.dataTransfer.setData('text/plain', 'card')">Card</div><div style="user-select:none" onmousedown="held = true">Knob</div><div style="height:2000px"></div>
    <div data-testid="done" ondragover="event.preventDefault()" ondrop="event.preventDefault(); document.title = event.dataTransfer.getData('text/plain') + ' dropped'">Done</div><div style="height:2000px"></div>
    <div data-testid="end" onmouseup="if (held) document.title += ', knob at end'">End</div><div style="height:2000px"></div><div data-testid="list" style="height:100px;overflow:auto"><div style="height:900px">list</div></div><script>held = false</script>`
  )),
  "a control that CSS turns off": Effect.gen(function*() {
    const { message } = yield* Effect.flip(Page.click(Locator.text("Save")))
    yield* Page.click(Locator.text("Icon"))
    return is([message, yield* Page.title], [`Couldn't click "Save": button "Save" is disabled.`, "Icon"])
  }).pipe(
    Effect.provideService(Page.Patience, "1 second"),
    on(
      "",
      `<div><button style="pointer-events:none">Save</button></div><button><span style="pointer-events:none">Icon</span></button><script>onclick = (e) => document.title += e.target.textContent</script>`
    )
  ),
  "inside frames and shadow roots": Effect.gen(function*() {
    const text = yield* Page.text
    yield* Page.click(Locator.role("button", { name: "In frame" }))
    yield* Page.click(Locator.role("button", { name: "In shadow" }))
    yield* Page.fill(Locator.label("Deep"), "typed")
    return is([
      /Frame words/.test(text),
      /slotted/.test(text),
      yield* Page.title,
      yield* Page.textOf(Locator.label("Deep"))
    ], [true, true, "framed shadowed", "typed"])
  }).pipe(
    on(
      "",
      `<p>Top</p><div style="height:900px"></div><iframe src="/inner" style="margin:30px;border:5px solid"></iframe><x-card><i>slotted</i></x-card>
    <script>customElements.define("x-card", class extends HTMLElement { connectedCallback() { const r = this.attachShadow({ mode: "open" }); r.innerHTML = "<button>In shadow</button><slot></slot><label>Deep <input></label>"; r.querySelector("button").onclick = () => { document.title = (document.title + " shadowed").trim() } } })</script>`,
      {
        "start.example/inner": html(
          "Inner",
          `<p>Frame words</p><div style="height:400px"></div><button onclick="top.document.title = 'framed'">In frame</button>`
        )
      }
    )
  ),
  "what comes later in a window of the same site, and in a frame that was touched before it loaded": Effect.gen(
    function*() {
      const later = Effect.gen(function*() {
        yield* Page.fill(Locator.label("Name"), "Ada")
        yield* Page.click(Locator.text("Later"))
        return yield* Page.textOf(Locator.text(/^It came/))
      })
      const inWindow = yield* Effect.provide(later, Page.layerOpenedBy(Page.click(Locator.text("Open"))))
      return is([inWindow, yield* later], ["It came, Ada", "It came, Ada"])
    }
  ).pipe(on(
    "",
    `<button onclick="window.open('/inner')">Open</button><iframe src="/inner"></iframe><script>document.querySelector("iframe").contentWindow.touched = 1</script>`,
    {
      "start.example/inner": html(
        "Inner",
        `<label>Name <input></label><button>Later</button><p>-</p><script>document.querySelector("button").onclick = () => setTimeout(() => { document.querySelector("p").textContent = "It came, " + document.querySelector("input").value }, 900)</script>`
      )
    }
  )),
  "every window that a click opens": Effect.gen(function*() {
    yield* Page.goto("https://a.example")
    const opened = yield* Browser.opened.pipe(
      Stream.take(3),
      Stream.runDrain,
      Effect.forkChild({ startImmediately: true })
    )
    yield* Page.click(Locator.text("Open"))
    yield* Fiber.join(opened).pipe(Effect.timeout("10 seconds"))
    return is((yield* Browser.pages).length, 4)
  }).pipe(pages({
    "a.example/": html(
      "",
      `<button onclick="for (const name of ['b', 'c', 'd']) window.open('/' + name, name)">Open</button>`
    ),
    "a.example/b": html("B", ""),
    "a.example/c": html("C", ""),
    "a.example/d": html("D", "")
  })),
  "an act that closes its window": Effect.gen(function*() {
    const inWindow = (act: Effect.Effect<unknown, PageError.PageError, Page.Page>) =>
      act.pipe(
        Effect.match({ onFailure: ({ message }) => message, onSuccess: () => "done" }),
        Effect.provide(Page.layerOpenedBy(Page.click(Locator.text("Open"))))
      )
    return is([
      yield* inWindow(Page.click(Locator.text("Allow"))),
      yield* inWindow(Page.fill(Locator.label("Code"), "ab")),
      yield* inWindow(Effect.andThen(Page.click(Locator.label("Code")), Page.press("Enter"))),
      yield* inWindow(Page.fill(Locator.label("Shy"), "ab"))
    ], ["done", "done", "done", `Couldn't fill "Shy" with "ab": the tab was closed.`])
  }).pipe(on("", `<button onclick="window.open('/window')">Open</button>`, {
    "start.example/window": html(
      "Window",
      `<form onsubmit="window.close()"><label>Code <input oninput="if (this.value === 'ab') window.close()"></label></form>
      <button onclick="window.close()">Allow</button><label>Shy <input onfocus="window.close()"></label>`
    )
  })),
  "what a frame shows before it has loaded": Effect.gen(function*() {
    yield* Page.waitFor(Locator.text("Shown")).pipe(Effect.timeout("3 seconds"))
    return is(true, true)
  }).pipe(
    Browser.onRequest(`${start}slow.png`, Effect.delay(Effect.succeed(HttpServerResponse.empty()), "5 seconds")),
    on("", `<iframe src="/first"></iframe>`, {
      "start.example/first": html("First", `<script>setTimeout(() => { location.href = "/next" }, 1200)</script>`),
      "start.example/next": html("Next", `<p>Shown</p><img src="/slow.png">`)
    })
  ),
  "an old page of frames": Effect.gen(function*() {
    yield* Page.goto(start)
    const text = yield* Page.text
    yield* Page.fill(Locator.label("Word"), "typed")
    yield* Page.click(Locator.role("button", { name: "Go" }))
    return is([text.split("\n"), yield* Page.textOf(Locator.text(/^did/))], [
      ["LEFT", "RIGHT", "Word Go", "-"],
      "did typed"
    ])
  }).pipe(pages({
    "start.example/": HttpServerResponse.html(
      `<frameset rows="50%,50%"><frameset cols="50%,50%"><frame src="/left"><frame src="/right"></frameset><frame src="/form"></frameset>`
    ),
    "start.example/left": html("Left", "LEFT"),
    "start.example/right": html("Right", "RIGHT"),
    "start.example/form": html(
      "Form",
      `<label>Word <input></label> <button onclick="p.textContent = 'did ' + document.querySelector('input').value">Go</button><p id="p">-</p>`
    )
  })),
  "a window of Chrome's own over the page": Effect.gen(function*() {
    // A real server, as Chrome asks for a password only where the network itself says that one is needed.
    const server = createServer(({ url }, answer) =>
      url === "/private"
        ? answer.writeHead(401, { "www-authenticate": `Basic realm="x"` }).end("Who are you?")
        : answer.writeHead(200, { "content-type": "text/html" }).end(
          `<title>Start</title><button onclick="document.title = 'gone'">Go</button><iframe src="/private"></iframe>`
        )
    )
    yield* Effect.acquireRelease(
      Effect.promise(() => once(server.listen(0, "127.0.0.1"), "listening")),
      () => Effect.sync(() => server.close().closeAllConnections())
    )
    const { port } = server.address() as AddressInfo
    yield* Page.goto(`http://127.0.0.1:${port}/`)
    const said = yield* Page.click(Locator.text("Go")).pipe(
      Effect.as("clicked"),
      Effect.catch(({ message }) => Effect.succeed(message))
    )
    const pressed = yield* Page.press("a").pipe(
      Effect.as("pressed"),
      Effect.catch(({ message }) => Effect.succeed(message))
    )
    const typed = yield* Page.type("a").pipe(
      Effect.as("typed"),
      Effect.catch(({ message }) => Effect.succeed(message))
    )
    const { product } = yield* Browser.send("Browser.getVersion")
    // A headless shell has no windows of its own, so there both arrive.
    return is(
      [said, yield* Page.title, pressed, typed],
      product.startsWith("Headless") ? ["clicked", "gone", "pressed", "typed"] : [
        `Couldn't click "Go": button "Go" is covered by a window of Chrome's own.`,
        "Start",
        `Couldn't press a: page is covered by a window of Chrome's own.`,
        `Couldn't type "a": page is covered by a window of Chrome's own.`
      ]
    )
  }).pipe(Effect.scoped, Effect.provide(another)),
  "what shows of a page, and what doesn't": Effect.gen(function*() {
    const outline = yield* Page.outline
    const said = Outline.format(outline).replace(/^.*\n/, "").replace(/\be\d+ /g, "")
    yield* Page.select(Locator.label("Size"), "Small")
    const size = yield* evaluate(() => document.querySelector("select")!.value)
    return is([said.split("\n"), /twelve|folded|later|Small/.test(Outline.text(outline)), size], [
      [
        `[button "Hover"]`,
        `[button "More"]`,
        `[button "Less" (open)]`,
        "open words",
        `[textbox "Query" = ""]`,
        `[textbox "Quantity" = ""]`,
        `[textbox "Seed" = "••••"]`,
        `[tab "Mail Close mail" (selected)] [button "Close mail"]`,
        `[switch "Wifi" ticked]`,
        `[button "Save" (disabled)] [button "Behind" (disabled)] [button "Grouped" (disabled)]`,
        `[combobox "Size" = "Large"]`,
        `[treeitem "Fruit"]`,
        `[treeitem "Fig"]`,
        "The Good Life, longword",
        "Recovery code: •••• ••••",
        "Fades in once it is scrolled to"
      ],
      false,
      "Small"
    ])
  }).pipe(
    on(
      "Shows",
      `<p style="opacity:0">clear notice <button>Hover</button></p><details><summary>More</summary><p>folded words</p></details>
    <details open><summary>Less</summary><p>open words</p></details><div hidden="until-found">found later</div>
    <label for="q" hidden>Query</label><input id="q" placeholder="Type here"><span id="n" style="display:none">Quantity</span><input aria-labelledby="n">
    <div role="textbox" contenteditable style="-webkit-text-security:disc" aria-label="Seed">twelve words</div>
    <div role="tab" aria-selected="true">Mail <button aria-label="Close mail">x</button></div><div role="switch" aria-checked="true" aria-label="Wifi"></div>
    <fieldset disabled style="display:contents"><button>Save</button></fieldset><span inert><button>Behind</button></span><span role="group" aria-disabled="true"><button>Grouped</button></span>
    <select aria-label="Size"><option>Small</option><option selected>Large</option></select>
    <ul role="tree"><li role="treeitem">Fruit<ul role="group"><li role="treeitem">Fig</li></ul></li></ul><p style="text-transform:capitalize">the good life, <span style="text-transform:none">long<wbr>word</span></p>
    <p>Recovery code: <span style="-webkit-text-security:disc">twelve words</span></p><p style="opacity:0;margin-top:3000px">Fades in once it is scrolled to</p>`
    )
  ),
  "a press in a frame that a style enlarges": Effect.gen(function*() {
    yield* Page.click(Locator.role("button", { name: "Far" }))
    const [button] = yield* Page.find(Locator.role("button", { name: "Far" }))
    const { height, width } = button!.box
    return is([yield* Page.title, width, height], ["far", 160, 60])
  }).pipe(
    on(
      "Enlarged",
      `<iframe src="/frame" style="border:4px solid;width:300px;height:200px;transform:scale(2);transform-origin:0 0"></iframe>`,
      {
        "start.example/frame": html(
          "Frame",
          `<button style="position:absolute;left:200px;top:140px;width:80px;height:30px" onclick="parent.document.title = 'far'">Far</button>`
        )
      }
    )
  ),
  "a click in the middle of another site's frame": Effect.gen(function*() {
    yield* Page.click(Locator.attr("title", "Pay"))
    yield* Page.waitFor(Locator.text("paid")).pipe(Effect.timeout("20 seconds"))
    return undefined
  }).pipe(
    on(
      "Pay",
      `<p id="p">?</p><iframe title="Pay" src="https://pay.example/" style="width:300px;height:80px"></iframe><script>onmessage = (e) => { p.textContent = e.data }</script>`,
      { "pay.example/": html("Pay", `<script>onclick = () => parent.postMessage("paid", "*")</script>`) }
    )
  ),
  "a frame of another site, by points": Effect.gen(function*() {
    const outline = Outline.format(yield* Page.outline)
    const [frame] = yield* Page.find(Locator.attr("title", "Pay"))
    const { x, y } = frame!.box
    yield* Page.click({ x: x + 60, y: y + 20 })
    yield* Page.type("4242")
    yield* Page.press("Enter")
    yield* Page.waitFor(Locator.text("paid 4242")).pipe(Effect.timeout("20 seconds"))
    return /\[e\d+ iframe "Pay"\] \(another site's/.test(outline) && !/hidden words/.test(outline) ? undefined : outline
  }).pipe(
    on(
      "Card",
      `<p id="p">?</p><iframe title="Pay" src="https://pay.example/" style="width:300px;height:80px"></iframe><script>onmessage = (e) => { p.textContent = "paid " + e.data }</script>`,
      {
        "pay.example/": html(
          "Pay",
          `<style>body{margin:0}</style><input style="width:200px;height:30px"><p>hidden words</p><script>document.querySelector("input").onkeydown = (e) => { if (e.key === "Enter") parent.postMessage(e.target.value, "*") }</script>`
        )
      }
    )
  ),
  "two tabs act at once": Effect.gen(function*() {
    const one = (name: string) =>
      Effect.gen(function*() {
        yield* Page.goto(start)
        for (let i = 0; i < 3; i++) {
          yield* Page.fill(Locator.label("Word"), `${name}${i}`)
          yield* Page.press("Enter")
          yield* Page.waitFor(Locator.role("listitem").pipe(Locator.showing(`${name}${i}`)))
        }
        const shown = yield* Page.screencast.pipe(Stream.take(2), Stream.runCollect, Effect.timeoutOption("20 seconds"))
        return [
          yield* evaluate(() => Array.from(document.querySelectorAll("li"), (li) => li.textContent).join()),
          Option.isSome(shown)
        ]
      }).pipe(Effect.provide(Page.layer))
    return is(yield* Effect.all([one("a"), one("b"), one("c")], { concurrency: 3 }), [["a0,a1,a2", true], [
      "b0,b1,b2",
      true
    ], ["c0,c1,c2", true]])
  }).pipe(
    on(
      "Tabs",
      `<label>Word <input></label><ul></ul><i id="n"></i><script>document.querySelector("input").onkeydown = (e) => { if (e.key === "Enter") { document.querySelector("ul").innerHTML += "<li>" + e.target.value + "</li>" } }
    setInterval(() => { n.textContent = Math.random() }, 100)</script>`
    )
  ),
  "what a page tells": Effect.gen(function*() {
    const seen: Array<string> = []
    const ready = yield* Deferred.make<void>()
    const watching = yield* Page.events.pipe(
      Stream.runForEach((event) =>
        Effect.sync(() => seen.push(event._tag === "Acted" ? `Acted ${Act.format(event.act)}` : event._tag))
      ),
      Effect.forkChild({ startImmediately: true })
    )
    const failed = yield* Effect.forkChild(Stream.runHead(failedRequests), { startImmediately: true })
    yield* Deferred.succeed(ready, undefined)
    yield* Page.click(Locator.text("Do"))
    yield* Effect.sleep("500 millis")
    yield* Page.goto("https://start.example/next")
    yield* Fiber.interrupt(watching)
    const why = Option.getOrThrow(yield* Fiber.join(failed))
    const order = seen.filter((name) => !/Pointer/.test(name))
    return is([order.toSorted(), order.at(-1), why.why], [
      [
        "Acted click \"Do\"",
        "Acted go to https://start.example/next",
        "DialogAnswered",
        "Loaded",
        "Navigated",
        "Navigated",
        "OpenedTab",
        "RequestFailed",
        "Requested",
        "Requested",
        "Responded",
        "ScriptFailed",
        "ScriptFailed"
      ],
      "Loaded",
      "net::ERR_BLOCKED_BY_CLIENT.Inspector"
    ])
  }).pipe(
    Browser.onRequest("https://blocked.example/*", Browser.block),
    on(
      "Events",
      `<button onclick="console.error('bad'); setTimeout(() => { throw new Error('worse') }); history.pushState({}, '', '/pushed'); alert('hi'); fetch('https://blocked.example/').catch(() => {}); window.open('/pop')">Do</button>`,
      { "start.example/next": html("Next", ""), "start.example/pop": html("Pop", "") }
    )
  ),
  "what changed, and by which act": Effect.gen(function*() {
    const seen: Array<string> = []
    const watching = yield* Page.changes.pipe(
      Stream.runForEach((change) => Effect.sync(() => seen.push(Change.format([change])))),
      Effect.forkChild({ startImmediately: true })
    )
    yield* Effect.sleep("200 millis")
    yield* Page.click(Locator.text("Apply"))
    yield* Page.waitForGone(Locator.text("Working…"))
    yield* Effect.sleep("200 millis")
    yield* Fiber.interrupt(watching)
    const net = yield* Page.click(Locator.text("Apply")).pipe(Change.during, Effect.map(Change.format))
    return is([seen, net], [[
      `"Total" changed from "€90" to "€84", after click "Apply"`,
      `"Working…" appeared, after click "Apply"`,
      `"Working…" went, after click "Apply"`
    ], `"Total" changed from "€84" to "€78"\n"Working…" came and went`])
  }).pipe(
    on(
      "Shop",
      `<p>Total <b id="t">€90</b></p><button onclick="t.textContent = '€' + (t.textContent.slice(1) - 6); const w = document.createElement('p'); w.textContent = 'Working…'; document.body.append(w); setTimeout(() => w.remove(), 300)">Apply</button>`
    )
  ),
  "a clock isn't a click's doing": Effect.gen(function*() {
    const seen: Array<string> = []
    const watching = yield* Page.changes.pipe(
      Stream.runForEach((change) =>
        Effect.sync(() => seen.push(`${change.element.name}${change.followed ? " by an act" : ""}`))
      ),
      Effect.forkChild({ startImmediately: true })
    )
    yield* Effect.sleep("500 millis")
    yield* Page.click(Locator.text("Add"))
    yield* Effect.sleep("500 millis")
    yield* Fiber.interrupt(watching)
    return is([...new Set(seen)].toSorted(), ["Count by an act", "Time"])
  }).pipe(
    on(
      "Clock",
      `<p>Time <b id="t">0</b></p><p>Count <b id="n">0</b></p><button onclick="n.textContent = +n.textContent + 1">Add</button><script>setInterval(() => { t.textContent = +t.textContent + 1 }, 150)</script>`
    )
  ),
  "a feed isn't a click's doing": Effect.gen(function*() {
    const seen: Array<string> = []
    const watching = yield* Page.changes.pipe(
      Stream.runForEach((change) =>
        Effect.sync(() => seen.push(`${change.after}${change.followed ? " by an act" : ""}`))
      ),
      Effect.forkChild({ startImmediately: true })
    )
    yield* Effect.sleep("700 millis")
    yield* Page.click(Locator.text("Add"))
    yield* Effect.sleep("700 millis")
    yield* Fiber.interrupt(watching)
    return is([...new Set(seen)].toSorted(), ["Mine by an act", "New"])
  }).pipe(
    on(
      "Feed",
      `<ul></ul><p></p><button onclick="document.querySelector('p').append(Object.assign(document.createElement('b'), { textContent: 'Mine' }))">Add</button><script>setInterval(() => { document.querySelector("ul").append(Object.assign(document.createElement("li"), { textContent: "New" })) }, 200)</script>`
    )
  ),
  "pictures of parts, at once and given up": Effect.gen(function*() {
    const of = (id: string) => Page.screenshotOf(Locator.testId(id))
    const live = new Set<string>()
    const watching = yield* Page.screencast.pipe(
      Stream.runForEach((shot) => Effect.map(inWords(shot), (words) => live.add(words))),
      Effect.forkChild({ startImmediately: true })
    )
    const whole = yield* inWords(yield* Page.screenshot)
    const parts = yield* Effect.all([of("one"), of("two"), of("one")], { concurrency: 3 })
    yield* Effect.timeoutOption(of("two"), "5 millis")
    yield* Effect.sleep("300 millis")
    const again = yield* inWords(yield* Page.screenshot)
    yield* Fiber.interrupt(watching)
    const below = yield* of("three")
    const { x, y } = yield* Effect.orDie(evaluate(() => ({ x: scrollX, y: scrollY })))
    const flat = yield* Effect.flip(Page.screenshotOf({ x: 10, y: 20, width: -5, height: 5 }))
    const endless = yield* Effect.flip(Page.screenshotOf({ x: -Infinity, y: 20, width: 50, height: 5 }))
    const words = yield* Effect.forEach([...parts, below], inWords, { concurrency: 1 })
    const refused = [flat.message, endless.message]
    return is([words, below.box.y + below.box.height + y - x, refused, yield* evaluate(() => document.title)], [
      ["200x100 red", "300x150 blue", "200x100 red", "200x100 green"],
      3100,
      [
        "Couldn't take a screenshot: the part at 10, 20 is hidden.",
        "Couldn't take a screenshot: the part at -Infinity, 20 is hidden."
      ],
      "Never resized"
    ]) ?? is([again, ...live], [whole, whole])
  }).pipe(
    on(
      "Never resized",
      `<style>div{position:absolute;width:200px;height:100px}</style><div data-testid="one" style="left:20px;top:30px;background:red"></div>
    <div data-testid="two" style="left:400px;top:200px;width:300px;height:150px;background:blue"></div><div data-testid="three" style="top:3000px;background:lime"></div>
    <script>onresize = () => { document.title = "Resized" }</script>`
    )
  ),
  "pictures while the page goes elsewhere": Effect.gen(function*() {
    const both = Effect.all([Page.screenshot, Page.screenshotOf({ x: 0, y: 0, width: 200, height: 100 })], {
      concurrency: 2
    })
    const taken = yield* Effect.forEach(Array.from({ length: 20 }, (_, i) => i * 3), (wait) =>
      Effect.gen(function*() {
        const going = yield* Effect.forkChild(Page.click(Locator.role("link")))
        const shots = yield* both.pipe(Effect.timeoutOption("5 seconds"), Effect.delay(wait))
        yield* Fiber.join(going)
        return Option.isSome(shots)
      }), { concurrency: 1 })
    return is(taken.filter((all) => !all).length, 0)
  }).pipe(on("Here", `<a href="/">On</a>${"<p>Words to draw</p>".repeat(60)}`)),
  "a secret, typed in a way of one's own": Effect.gen(function*() {
    const given: Array<string> = []
    const typed: Array<string> = []
    const byLetter = Effect.provideService(Presentation.Typing, (text) => {
      given.push(text)
      return Stream.fromIterable(text).pipe(Stream.tap((letter) => Effect.sync(() => typed.push(letter))))
    })
    yield* Page.fill(Locator.label("Pin"), Redacted.make("hü👩‍🚀 2")).pipe(byLetter)
    yield* Page.fill(Locator.label("Name"), "Ada").pipe(byLetter)
    const values = yield* evaluate(() => Array.from(document.querySelectorAll("input"), (field) => field.value))
    return is([given, new Set(typed.slice(0, given[0]?.length)).size, values], [[given[0], "Ada"], 1, [
      "hü👩‍🚀 2",
      "Ada"
    ]]) ??
      (/^•+$/.test(given[0] ?? "") ? undefined : given[0])
  }).pipe(on("Pin", `<label>Pin <input type="password"></label><label>Name <input></label>`)),
  "a secret goes where nobody can read it, or nowhere": Effect.gen(function*() {
    const secret = Redacted.make("hunter2")
    yield* Page.fill(Locator.label("Late"), secret)
    const refused = yield* Effect.flip(Page.fill(Locator.label("Name"), secret))
    yield* Page.click(Locator.label("Name"))
    const typed = yield* Effect.flip(Page.type(secret))
    const values = yield* evaluate(() => Array.from(document.querySelectorAll("input"), (field) => field.value))
    return is([values, refused.reason._tag, typed.reason._tag, refused.message.includes("hunter2")], [
      ["hunter2", ""],
      "Refused",
      "Refused",
      false
    ])
  }).pipe(on("Sign in", `<label>Late <input onfocus="this.type = 'password'"></label><label>Name <input></label>`)),
  "a row whose button comes up under the pointer": Effect.gen(function*() {
    const { message, reachedPage } = yield* Effect.flip(Page.click(Locator.testId("row")))
    yield* Page.click(Locator.role("button", { name: "Archive" }))
    return is([message, reachedPage, yield* evaluate(() => (globalThis as any).heard)], [
      `Couldn't click "Letter": div "Letter" is covered by button "Archive".`,
      false,
      ["Archive"]
    ])
  }).pipe(
    Effect.provideService(Page.Patience, "400 millis"),
    on(
      "Mail",
      `<style>button { position: absolute; left: 80px; top: 0; width: 40px; display: none } div:hover button { display: block }</style>
      <div data-testid="row" style="position:relative;width:200px;height:30px" onclick="heard.push(event.target.textContent.trim())">Letter <button>Archive</button></div>
      <script>heard = []</script>`
    )
  ),
  "a page that a script draws a little later": on(
    "Later",
    `<div id="root"></div><script>setTimeout(() => { root.innerHTML = "<h1>Here</h1>" }, 900)</script>`
  )(
    Effect.map(Page.outline, (outline) => is(Outline.text(outline).trim(), "Here"))
  ),
  "a server that breaks off has got the request": Effect.gen(function*() {
    const server = createServer((request) => request.socket.destroy())
    yield* Effect.acquireRelease(
      Effect.promise(() => once(server.listen(0, "127.0.0.1"), "listening")),
      () => Effect.sync(() => server.close())
    )
    const { port } = server.address() as AddressInfo
    const broken = yield* Effect.flip(Page.goto(`http://127.0.0.1:${port}/order`))
    yield* Effect.promise(() => new Promise((resolve) => server.close(resolve)))
    const nobody = yield* Effect.flip(Page.goto(`http://127.0.0.1:${port}/order`))
    return is([broken.reachedPage, nobody.reachedPage], [true, false])
  }).pipe(Effect.scoped, Effect.provide(another)),
  "nothing happens that can't": Effect.gen(function*() {
    yield* Page.fill(Locator.label("Name"), "Ada")
    const said = yield* Effect.forEach(
      [
        Page.press("Ctrl+A"),
        Page.check(Locator.label("Name")),
        Page.click(Locator.text("Go")).pipe(Act.guard(() => Effect.succeed(false)))
      ],
      (act) => Effect.map(Effect.flip(act), (error) => `${error.message} ${error.reachedPage}`),
      { concurrency: 1 }
    )
    return is([said, yield* Page.textOf(Locator.label("Name")), yield* Page.title], [
      [
        "Couldn't press Ctrl+A: nothing matches the key Ctrl. The nearest: Control. false",
        `Couldn't tick it: textbox "Name" is another kind of element. false`,
        `Couldn't click "Go": A guard said no. false`
      ],
      "Ada",
      "0"
    ])
  }).pipe(on("0", `<label>Name <input></label><button onclick="document.title = 1">Go</button>`)),
  "behind another tab": Effect.gen(function*() {
    yield* Page.click(Locator.text("Open"))
    yield* Effect.sleep("500 millis")
    // Without a word to Chrome it draws nothing of a tab behind another one, and these never end.
    const acted = yield* Effect.gen(function*() {
      yield* Page.fill(Locator.label("Name"), "Ada")
      yield* Page.scroll({ y: 200 })
      yield* Page.still
    }).pipe(Effect.timeoutOption("10 seconds"))
    const page = yield* evaluate(
      () => [document.visibilityState, document.hasFocus(), document.querySelector("input")!.value, scrollY]
    )
    return is([(yield* Browser.pages).length, page, Option.isSome(acted)], [2, [
      "visible",
      true,
      "Ada",
      200
    ], true])
  }).pipe(
    on(
      "Behind",
      `<a href="/next" target="_blank">Open</a> <label>Name <input></label><div style="height:3000px"></div>`,
      { "start.example/next": html("Next", "") }
    )
  ),
  "back, reload, gone": Effect.gen(function*() {
    yield* Page.goto("https://start.example/next")
    yield* Page.back
    const first = yield* Page.title
    yield* evaluate(() => {
      document.title = "touched"
    })
    yield* Page.reload
    const again = yield* Page.title
    const nothing = yield* Effect.flip(Effect.andThen(Page.back, Page.back).pipe(Effect.andThen(Page.back)))
    return is([first, again, nothing.message], [
      "First",
      "First",
      "Couldn't go back: the page before this one didn't load: there is none."
    ])
  }).pipe(on("First", "", { "start.example/next": html("Next", "") })),
  "typing at a steady pace, and ready by a sign": Effect.gen(function*() {
    const [took] = yield* Effect.timed(Page.fill(Locator.label("Name"), "ten letter").pipe(steadyTyping))
    return Number.parseInt(String(took)) > 5e8 && (yield* Page.textOf(Locator.label("Name"))) === "ten letter" &&
        (yield* Page.find(Locator.testId("app-loaded"))).length === 1
      ? undefined
      : `took ${took}`
  }).pipe(
    on(
      "Type",
      `<label>Name <input></label><script>setTimeout(() => { document.body.innerHTML += "<i data-testid=app-loaded>.</i>" }, 700)</script>`
    ),
    readyHere
  ),
  "to a corner, the way that a person took": Effect.gen(function*() {
    yield* Page.click(Locator.text("Go")).pipe(recordedStrokes)
    return is(yield* Page.title, "Followed")
  }).pipe(
    on(
      "Still",
      `<button style="position:fixed;right:0;bottom:0" onclick="document.title = moves > 2 ? 'Followed' : 'Jumped'">Go</button>
    <script>moves = 0; onmousemove = () => { moves++ }</script>`
    )
  ),
  "what goes on in the viewport": Effect.gen(function*() {
    yield* Page.scroll({ y: 800 })
    const y = yield* evaluate(() => scrollY)
    yield* Page.scroll({ y: 120, over: Locator.testId("list") })
    const inner = yield* evaluate(() => [scrollY, document.querySelector("[data-testid=list]")!.scrollTop])
    const seen = Outline.text(Outline.inView(yield* Page.outline))
    yield* Page.hover(Locator.text("Menu"))
    const menu = yield* Page.find(Locator.text("Item"))
    return is([y, inner, /Top/.test(seen), /Menu/.test(seen), menu.length], [800, [800, 120], false, true, 1])
  }).pipe(
    on(
      "Scroll",
      `<style>#m div{display:none}#m:hover div{display:block}</style><h1>Top</h1><div style="height:900px"></div><div data-testid="list" style="height:100px;overflow:auto"><div style="height:900px">list</div></div>
    <div id="m">Menu<div>Item</div></div><div style="height:2000px"></div>`
    )
  )
}
await runAll(checks)
void Presentation
void PageEvent
