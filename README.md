# effect-browser

Use Chrome from Effect programs, by steps of your own or a language model's. This one searches a site and prints the page:

```ts
import { Chromium } from "@effect-browser/chromium"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, FileSystem, Layer, Schema, Stream } from "effect"
import { Locator, Outline, Page } from "effect-browser"

const search = Effect.fn("search")(function*(words: string) {
  yield* Page.goto("https://news.example")
  yield* Page.fill(Locator.label("Search"), words)
  yield* Page.press("Enter")
  yield* Page.waitFor(Locator.role("heading", { name: /results/ }))
  yield* Console.log(Outline.format(yield* Page.outline)) // the page in words, as a model reads it
}, Effect.timeout("30 seconds"))

search("effect").pipe(Effect.provide(Chromium.layer), Effect.provide(NodeServices.layer), NodeRuntime.runMain)
```

```sh
npm install effect-browser@alpha @effect-browser/chromium@alpha effect @effect/platform-node
```

It runs under Node and Bun, with a Chrome or Chromium that is installed, or that `CHROMIUM_PATH` names. **This is an early
version.** npm's `beta` under this name is the library before it, with another API, from
[effect-agent-browserbase](https://github.com/mannyc2/effect-agent-browserbase).

- **You provide the page.** `Page` functions work on the page at hand, the service `Page.Page`. `Chromium.layer` starts a
  `Browser.Browser` and gives its first page, each time you provide it. A hosted browser will be a layer in its place, from a
  package that isn't built yet.
- **You pipe a program through how it's done:** `program.pipe(Browser.onDialog(…))`, `program.pipe(Act.guard(…))`.
- **Time is yours.** Input waits up to 10 seconds for its target, and `Page.waitFor` for ever. Bound them with `Effect.timeout`.
  A `goto` given up before the new page begins leaves the tab on the old one, with what was filled in.

## Everything a page does

Without parentheses it is an effect, or a stream where the list says so. In a tab, acts go in the order asked, and a read waits
for those asked before it, also while a guard thinks. Pictures, `changes` and `events` don't wait.

- **Go:** `goto(url)`, `back`, `reload`, `close`, `resize({ width: 1280, height: 720 })`. `goto` fails with `NotLoaded` where the
  site can't be reached or a rule blocks it. An error page that a site answers with does load.
- **Act:** `click(target)`, `click(target, { button: "right", count: 2 })`, `hover(target)`, `drag(from, to)`,
  `fill(field, text)` in place of what a field holds, `select(field, "Norway")`, `check(field)` and `check(field, false)` for a
  checkbox, `scroll({ y: 600 })`. `type(text)` and `press("Control+A")` go to what has the cursor, so `click` or `fill` that
  first. Take care where you repeat a key: once a press leads to another page, the next one is for that page.
  A `text` can be `Redacted`, and is so by itself in a field for a password, a card or a code. No other field takes a
  `Redacted`, as anyone could read it there.
  `Page.click(row).pipe(Page.holding("Shift"))` keeps a key down. What the page moves or draws anew meanwhile is found again. A
  press that would get to something else in its place never reaches the page.
- **Read:** `text` with its lines, `textOf(target)` on one line, `title`, `url`, `outline`; `find(locator)` gives every match
  now, and none is `[]`; `evaluate(schema, run, ...args)` runs a function in the page. The words of an outline leave out where
  links lead: `props.leadsTo` of an element has it.
- **Wait:** `waitFor(locator)` gives the first element to show, `waitForGone(locator)` ends when none is left.
  After `goto` a page is `settled` already. After a click that leads elsewhere it isn't, so a read may find only its first part:
  wait for what you need there, or until it is `settled`. That doesn't look at what a page marks as busy, but
  `waitForGone(Locator.attr("aria-busy", "true"))` does. `still` waits for the picture of a canvas to stop moving.
- **See:** `screenshot` and `screenshotOf(target)` give `{ data, mediaType, box, shownAt }`, where `data` is the JPEG's bytes.
  An element is brought into view first, and `box` says which part of the window you see. For all of a long page, `resize` the
  window first.
- **Follow,** as streams that go on until the tab is gone: `follow(read)` gives what any read gives, now and each time that
  changes. `screencast` gives screenshots, `changes` what changed, out of view too, but not a new title alone, and `events`
  navigations, requests, errors and acts.
- **Another tab,** as a layer: `layer` is a new one, `layerOpenedBy(effect)` the one that a click opens, `layerId(id)` one
  that is open.
- **Chrome's own protocol:** `send(command, params)` gives Chrome's typed answer, `on(event)` is a stream.
  `addInitScript(run, ...args)` runs a function before a page's own scripts.

A **target** is a `Locator` that only one element matches, an element that `find` gave, or a point `{ x, y }`.
`Locator.role("button", { name: "Send" })`, `label("Email")`, `text("Add")`, `placeholder("Search")` and `testId("cart")` find
elements. **A string is the whole name, label or text.** For a part of it, use a RegExp: `label(/email/i)`. Two functions
narrow any of them down: `Locator.role("listitem").pipe(Locator.showing("Lisbon"))` to what shows a text, since only controls,
headings, rows and cells have theirs as a name, and `button.pipe(Locator.inside(row))` to what is inside something else.
There are no CSS selectors: `Locator.attr("id", "total")` finds by `id`, `name`, `href` and the like, and `evaluate` gets at the
rest.

```ts
const Rows = Schema.Array(Schema.Struct({ city: Schema.String, degrees: Schema.FiniteFromString }))
// The function runs in the page, so it sees the page's globals and nothing of the program's.
const weather = Page.evaluate(
  Rows,
  () =>
    Array.from(document.querySelectorAll<HTMLTableRowElement>("#today tbody tr"), (row) => ({
      city: row.cells[0]?.innerText,
      degrees: row.cells[1]?.innerText
    }))
)

const photo = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  yield* fs.writeFile("page.jpg", (yield* Page.screenshot).data)
})

// Every function fails with one `PageError`. `isRetryable` is true only if the page can't have noticed the first try. Its
// `reason` is `NotFound`, `Ambiguous`, `NotUsable`, `NotLoaded`, `Refused`, `ScriptThrew`, `PageGone` or `BrowserLost`.
const send = Page.click(Locator.role("button", { name: "Send" })).pipe(
  Effect.retry({ times: 2, while: (error) => error.isRetryable }),
  Effect.catchReason("PageError", "NotFound", () => Console.log("Nothing to send."))
)

// Each effect given `Page.layer` has a tab of its own, which closes when that effect ends. So do all you want there in one.
const cities = Effect.forEach(
  ["oslo", "bergen"],
  (city) => Page.goto(`https://${city}.example`).pipe(Effect.andThen(Page.text), Effect.provide(Page.layer)),
  { concurrency: 2 }
)
const receipt = Page.text.pipe(
  Effect.provide(Page.layerOpenedBy(Page.click(Locator.role("link", { name: "Receipt" }))))
)

const prices = Page.follow(Page.textOf(Locator.testId("price"))).pipe(Stream.runForEach((price) => Console.log(price)))
const three = Page.follow(Page.find(Locator.role("listitem"))).pipe( // it never ends, so take what you wait for
  Stream.filter((items) => items.length >= 3),
  Stream.runHead // an `Option`
)
const cookies = Page.send("Storage.getCookies").pipe(Effect.map(({ cookies }) => cookies.map((cookie) => cookie.name)))
```

## Decide for every tab

These hold for all that a program does, in every tab, a model's tool calls included.

```ts
import { Act, Browser } from "effect-browser"
import { HttpServerResponse } from "effect/http"
const visit = search("effect").pipe(
  // The page's `confirm` and `prompt` boxes: `true` for OK, `false` for Cancel, or a prompt's text. Without this, Cancel.
  Browser.onDialog((dialog) => Effect.succeed(dialog.message.startsWith("Leave"))),
  // Requests whose whole address matches: answer them, `Browser.block` them, or let them go with `Browser.pass`. One that has
  // no answer when the program ends is blocked. Before some requests to another site, a browser asks that site with an
  // `OPTIONS`, and a rule is asked about that too. A page may read an answer for another site without more, as if that allowed
  // it. A body with a picked file in it can't be read, as Chrome doesn't tell that.
  Browser.onRequest("*://tracker.example/*", Browser.block),
  Browser.onRequest({ resourceType: "Image" }, Browser.block), // or "Font", "Media", "Script", "Stylesheet"
  // Stay on one site, wherever a link or a script leads. A guard on `goto` alone wouldn't do that.
  Browser.onRequest(
    { resourceType: "Document" },
    ({ url }) => url.startsWith("https://news.example/") ? Browser.pass : Browser.block
  ),
  // An answer is what `HttpRouter.add` takes: a response, an effect or a function.
  Browser.onRequest(
    "*/api/user",
    (request) => request.method === "GET" ? HttpServerResponse.json({ name: "Ada" }) : Browser.pass
  ),
  // Every open tab, and each new one before its scripts run.
  Browser.onPage(Page.addInitScript((theme) => localStorage.setItem("theme", theme), "dark")),
  // Every act, before it happens. `perform` does it, and `false` or a failure refuses it. An act is data: its `_tag` is
  // `Click`, `Press`, `Fill` and so on, and `element` has the `role` and `name` of what it is done to, and where a link leads
  // or a form goes. If that changes before the act gets to it, the guards are asked once more, and if it changes again, the act
  // fails with `NotUsable`. What comes first in the pipe sees an act first: this log has what the guard then refuses, and a
  // `Presentation.perform` after both would pause only for what they let pass.
  Act.transform((perform, act) => Effect.andThen(Effect.log(Act.format(act)), perform)),
  Act.guard((act) => Effect.succeed(act._tag !== "Click" || act.element.name !== "Buy"))
)
const captcha = Act.pauseUntil(Page.waitFor(Locator.text(/Thank you/))) // the program's own acts wait while a person acts
```

## Let a model do it

```ts
import { BrowserTools } from "effect-browser"
import { Chat, Decision, DecisionModel, McpProtocol, McpServer, Prompt } from "effect/ai"
const Hotel = Schema.Struct({ name: Schema.String, stars: Schema.Number })
const hotel = Effect.gen(function*() { // needs a LanguageModel, and a Browser and Page to start from
  const chat = yield* Chat.empty
  const task = { prompt: "Which hotel in Bergen has the best view?", toolkit: BrowserTools.toolkit, maxSteps: 50 }
  yield* chat.streamText(task).pipe(Stream.runDrain) // the model uses the tools until it is done, 50 rounds at most
  return (yield* chat.generateObject({ prompt: "Give your answer.", schema: Hotel })).value
  // or in plain words: (yield* chat.generateText({ prompt: "Give your answer." })).text
}).pipe(Effect.provide(BrowserTools.layer))

const Posting = Decision.make({
  input: Act.Act,
  decisions: { posts: Decision.probability({ instructions: "Doing this posts something in public." }) }
})
const quiet = hotel.pipe(Act.guard(Effect.fnUntraced(function*(act) {
  if (act._tag !== "Click" && act._tag !== "Press") return
  const { answers } = yield* DecisionModel.decide(Posting, { input: act })
  if (answers.posts.probability > 0.5) return yield* Act.refuse("It would post in public.") // the model is told
})))

const server = McpServer.layerStdio({
  name: "browser",
  version: "1.0.0",
  protocols: [McpProtocol.v2025_11_25],
  registrations: McpServer.toolkit(BrowserTools.toolkit)
})
const mcp = Layer.launch(server.pipe( // for any MCP client: NodeRuntime.runMain(mcp)
  Layer.provide(BrowserTools.layer),
  Layer.provide(Chromium.layer),
  Layer.provide(NodeServices.layer)
))
```

`BrowserTools.toolkit` is all of `Look`, `Find`, `Screenshot`, `Wait`, `Tabs`, which only read, and `Goto`, `Back`, `SwitchTab`,
`Click`, `Hover`, `Drag`, `Fill`, `Type`, `Press`, `Select`, `Scroll`. For some of them use `Toolkit.make(BrowserTools.Look, …)`
from `effect/ai`, with the same layer. `Toolkit.merge` adds tools of your own. `Goto` takes a model to web addresses only, not
to files of your computer. Calls that a model makes together are done one after the other. Once one has failed, the acts that
were asked for with it aren't done, so no form is sent without the field that couldn't be filled.

A [Yielded](https://github.com/yielded-dev/agent) agent takes the same toolkit and layer. This one also sees its tab before each
of its turns:

```ts
import { Agent, AgentRuntime, InMemory } from "@yielded/agent"
const scout = Agent.make("scout", {
  input: Schema.String,
  output: Hotel,
  instructions: "Answer with the help of the browser.",
  toolkit: BrowserTools.toolkit,
  policy: { toolResultBounds: { maxBytes: 2_000_000 } } // by default, a picture over 50 KiB is left out
})
const sight = { // the run keeps none of these pictures, so its history stays small
  load: () =>
    Effect.map(
      Page.screenshot,
      ({ data, mediaType }) => Prompt.make([{ role: "user", content: [{ type: "file", mediaType, data }] }])
    )
}
const scouted = AgentRuntime.run(scout, "Which hotel in Bergen has the best view?", { transientContext: sight }).pipe(
  Effect.provide(BrowserTools.layer),
  Effect.provide(InMemory.layer)
)
```

In a window longer than 1,280 pixels, give it a `BrowserTools.ScreenshotSize` as long, so that a point is the same in these
pictures and in those of its `Screenshot` tool.

Secrets stay out of all words and JSON, so out of a model's sight and your logs: what a field for a password, a card or a code
holds is `••••`, what is written there is `<redacted>`, and an address goes without its passwords and tokens. Your program has
each address whole, and a screenshot shows what the page does.

## Do it again without the model

A model finds the way once. `Walk.record` notes each act that worked, and `Walk.replay` does them again.

```ts
import { Walk } from "effect-browser"
const Kept = Schema.fromJsonString(Walk.Walk) // an array of acts, without their secrets
const learn = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const [found, walk] = yield* Walk.record(hotel)
  yield* fs.writeFileString("walk.json", yield* Schema.encodeEffect(Kept)(walk))
  return found
})
const hotelsIn = Effect.fn("hotelsIn")(function*(city: string) {
  const fs = yield* FileSystem.FileSystem
  const walk = yield* Schema.decodeEffect(Kept)(yield* fs.readFileString("walk.json"))
  const end = yield* Walk.replay(walk, { City: city }) // what goes into a field this time, by the field's name
  return yield* Page.text.pipe(Effect.provideService(Page.Page, end)) // the tab it ended in
}, Effect.catchTag("WalkStopped", ({ message }) => Effect.andThen(Effect.logWarning(message), learn)))
```

Each act waits for its element, which has to have the same role, name and surroundings as before. If the page, the site or the
cursor isn't as it was, the walk stops before it does something else. It also stops where its last act in a tab leads to another
site, and goes on in a new tab only if the same act opened it. `WalkStopped` has what is `left`, for `Walk.replay` or a model to
go on with, and the `page` where it stopped. `Walk.Likeness` makes the comparison looser, such as for a price in a row. Only
acts are in a walk: give the replay the same `Browser.onDialog` and the like.

## Follow it, show it, keep it going

```ts
import { HumanStrokes } from "@effect-browser/human-strokes"
import { Config } from "effect"
import { Change, Moment, Presentation } from "effect-browser"
import { LanguageModel } from "effect/ai"
import { FetchHttpClient } from "effect/http"
import { ChildProcess } from "effect/process"
// What changed on the page in each minute, and a screenshot of the window at its end, as a prompt that holds both.
const alerts = Moment.every("1 minute").pipe(
  Stream.map((moment) => Prompt.setSystem(Moment.toPrompt(moment), "Does anything here look wrong?")),
  Stream.mapEffect((prompt) => LanguageModel.generateText({ prompt })),
  Stream.runForEach((answer) => Console.log(answer.text))
)
const added = Page.click(Locator.text("Add")).pipe(Change.during, Effect.map(Change.format)) // what a click changed
const sizes = Page.screencast.pipe( // the page live: a slow reader skips to the newest picture
  Stream.runForEach((shot) => Console.log(shot.shownAt, shot.data.length))
)
const shown = search("effect").pipe(Presentation.perform) // with a pointer, typing and pauses like a person's
// The same with ways that people took with a pointer, from a package of its own.
const recorded = shown.pipe(Effect.provideService(Presentation.Path, Presentation.drawn(HumanStrokes.path)))

// It ends when the browser is lost, or after 2 hours, and starts again on a new one: `forever` goes around `provide`.
const forDays = <E>(show: Effect.Effect<never, E, Browser.Browser | Page.Page>) =>
  show.pipe(
    Browser.untilLost,
    Effect.timeoutOption("2 hours"),
    Effect.provide(Chromium.layer),
    Effect.forever
  )
// Two parts share a browser. Once it is lost, both go on in the next.
const together = Effect.gen(function*() {
  const browsers = yield* Browser.keep(Chromium.layer)
  yield* sizes.pipe(Browser.untilLost, Effect.provide(browsers.get), Effect.forever, Effect.forkScoped)
  return yield* alerts.pipe(Browser.untilLost, Effect.provide(browsers.get), Effect.forever)
})
// In a new tab of a Chrome that runs already with --remote-debugging-port=9222. A ws:// or wss:// address does as well.
// Rules for requests are for the tabs that this program opens there, and nobody else's.
const mine = search("effect").pipe(
  Effect.provide(Browser.layerUrl("http://127.0.0.1:9222")),
  Effect.provide(FetchHttpClient.layer)
)
// The same at a service, whose https:// or wss:// address has your key in it. Read like this, that shows in no log.
const hosted = Layer.unwrap(Effect.map(Config.Redacted("BROWSER_URL"), Browser.layerUrl))
// With flags of your own. Most containers need `--no-sandbox`, and `--user-data-dir=profile` keeps cookies for the next time.
const flagged = search("effect").pipe(
  Effect.provide(Chromium.layerCommand(ChildProcess.make("/usr/bin/chromium", ["--headless", "--no-sandbox"]))),
  Effect.provide(NodeServices.layer)
)
```

## Test it without a browser

This one needs `happy-dom` installed. Links lead on, forms are sent by a button or by Enter, fields hold what is typed, and a
page's own scripts don't run. An act that it can't do as Chrome does, such as to paste, fails and says so.

```ts
import { assert, it } from "@effect/vitest"
import { TestBrowser } from "effect-browser"
it.effect("searches", () =>
  Effect.gen(function*() {
    yield* search("effect")
    assert.deepStrictEqual(yield* TestBrowser.acts, [ // a click is `click "Send"`, a secret `fill "Pin" with <redacted>`
      `go to https://news.example`,
      `fill "Search" with "effect"`,
      `press Enter`
    ])
  }).pipe(Effect.provide(TestBrowser.layer({ // the HTML at each address, given without a query and found with any
    "https://news.example": `<form action="/results"><label>Search <input name="q"></label></form>`,
    "https://news.example/results": `<h1>3 results</h1>`
  }))))
```

What has a default can be swapped with `Effect.provideService`: `Page.Patience` and `Page.Ready` for waiting, `Presentation.Path`,
`Typing` and `Scrolling` for viewers, `BrowserTools.ScreenshotSize` for models.

`Locator` is Effect's own, which Effect still marks as experimental, so this library names one minor version of `effect`.
