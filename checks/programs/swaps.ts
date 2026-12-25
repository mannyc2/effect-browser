/** How to change each part without a new option from the library. Not one of the 15 programs, but the same check typechecks it. */
import { Browserbase } from "@effect-browser/browserbase"
import { Chromium } from "@effect-browser/chromium"
import { HumanStrokes } from "@effect-browser/human-strokes"
import { Console, Effect, Layer, Schedule, Schema, Semaphore, Stream } from "effect"
import {
  Act,
  Browser,
  BrowserTools,
  Change,
  Locator,
  Moment,
  Outline,
  Page,
  PageError,
  PageEvent,
  Presentation
} from "effect-browser"
import { Tool, Toolkit } from "effect/ai"
import { FetchHttpClient, HttpClient, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { ChildProcess } from "effect/process"
import { Socket } from "effect/socket"

// Where the browser comes from

/** A Chrome that runs already. */
export const attached = Browser.layerUrl("http://127.0.0.1:9222").pipe(Layer.provide(FetchHttpClient.layer))

/** Any other way to reach one: a socket that speaks Chrome's protocol is all a provider is. */
export const tunnelled = (socket: Browser.Provider) => Browser.layer.pipe(Layer.provide(socket))
export const direct = tunnelled(
  Socket.layerWebSocket("wss://chrome.example").pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal))
)

/** Another Chrome, with a profile to keep and a proxy. */
export const mine = Chromium.layerCommand(
  ChildProcess.make("google-chrome", ["--user-data-dir=profile", "--proxy-server=:8080"])
)

/** After a restart, the same hosted browser and the same tab. */
export const again = (session: string, tab: Page.Id) =>
  Page.text.pipe(Effect.provide(Page.layerId(tab)), Effect.provide(Browserbase.layerId(session)))

/** Signed in already: a stored context, which only one session at a time may save to. */
export const signedIn = (id: string) =>
  Browserbase.layerSession({ browserSettings: { context: { id, persist: true } } })

// A program that runs for days

/** Two parts on one browser. When it is lost, both go on in the next. */
export const station = <E1, R1, E2, R2>(watch: Effect.Effect<never, E1, R1>, act: Effect.Effect<void, E2, R2>) =>
  Effect.gen(function*() {
    const browsers = yield* Browser.keep(Browserbase.layer)
    const inEach = <A, E, R>(part: Effect.Effect<A, E, R>) =>
      part.pipe(Browser.untilLost, Effect.provide(browsers.get), Effect.forever)
    yield* Effect.all([inEach(watch), inEach(act)], { concurrency: "unbounded" })
  }).pipe(Effect.scoped)

/** A new browser every 5 hours, open before the last one goes. */
export const withoutGap = <E>(show: Effect.Effect<never, E, Browser.Browser | Page.Page>) =>
  Effect.gen(function*() {
    const browsers = yield* Browser.keep(Browserbase.layer)
    return yield* show.pipe(
      Browser.untilLost,
      Effect.raceFirst(Effect.sleep("5 hours").pipe(Effect.andThen(browsers.refresh))),
      Effect.provide(browsers.get),
      Effect.forever
    )
  }).pipe(Effect.scoped)

// What goes for every tab, while a program runs: `program.pipe(noImages)`

export const darkAndWide = Browser.onPage(Effect.gen(function*() {
  yield* Page.resize({ width: 1600, height: 900 })
  yield* Page.addInitScript((theme) => localStorage.setItem("theme", theme), "dark")
}))

/** A site may open tabs, but no more than ten stay open. */
export const tenTabs = Browser.onPage(Effect.gen(function*() {
  const { id } = yield* Page.Page
  if ((yield* Browser.pages).slice(10).some((page) => page.id === id)) yield* Page.close
}))

export const noImages = Browser.onRequest({ resourceType: "Image" }, Browser.block)

export const noSignIns = Browser.onRequest("*://accounts.google.com/*", Browser.block)

export const fakeCart = Browser.onRequest("*/api/cart", HttpServerResponse.json({ items: [] }))

/** Only what a rule allows, and nothing if the rule takes too long. */
export const careful = (allows: (method: string, url: string) => Effect.Effect<boolean>) =>
  Browser.onRequest(
    "*://bank.example/*",
    ({ method, url }) =>
      allows(method, url).pipe(Effect.timeout("5 seconds"), Effect.flatMap((yes) => yes ? Browser.pass : Browser.block))
  )

/** The network's own answer, changed on the way. */
export const freeShipping = Browser.onRequest(
  "*/api/shipping",
  (request) =>
    HttpClient.execute(HttpServerRequest.toClientRequest(request)).pipe(
      Effect.map(HttpServerResponse.fromClientResponse),
      Effect.map(HttpServerResponse.setHeader("x-shipping", "free"))
    )
)

/** A whole site of your own, as an `HttpRouter`. What it has no route for goes on to the network. */
export const madeUp = <A, E, R>(
  routes: Layer.Layer<never, never, HttpRouter.HttpRouter>,
  program: Effect.Effect<A, E, R>
) =>
  HttpRouter.toHttpEffect(routes).pipe(
    Effect.flatMap((app) => program.pipe(Browser.onRequest("*://shop.example/*", app))),
    Effect.scoped
  )

export const sayYes = Browser.onDialog(() => Effect.succeed(true))

// How a program's acts happen: `program.pipe(logged)`

export const logged = Act.transform((perform, act) => perform.pipe(Effect.tap(Effect.log(Act.format(act)))))

export const slowly = Act.transform((perform) => Effect.delay(perform, "1 second"))

/** A picture of the page after each act, for whoever checks the work later. */
export const audited = (keep: (jpeg: Uint8Array) => Effect.Effect<void>) =>
  Act.transform((perform) => perform.pipe(Effect.andThen(Page.screenshot), Effect.andThen(({ data }) => keep(data))))

/** A person approves each act. */
export const approved = (ask: (question: string) => Effect.Effect<boolean>) => Act.guard((act) => ask(Act.format(act)))

/** No more than this many acts. */
export const budget = (acts: number) => <A, E, R>(program: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Semaphore.make(acts), (left) => program.pipe(Act.guard(() => left.takeIfAvailable(1))))

// How acts look

export const steadyTyping = Effect.provideService(
  Presentation.Typing,
  (text) => Stream.fromIterable(text).pipe(Stream.schedule(Schedule.spaced("60 millis")))
)

export const recordedStrokes = Effect.provideService(Presentation.Path, Presentation.drawn(HumanStrokes.path))

// Reading and waiting

/** Waiting for something of your own: repeat a read until it is so. */
export const threeItems = Page.find(Locator.role("listitem")).pipe(
  Effect.repeat({ until: (items) => items.length === 3, schedule: Schedule.spaced("200 millis") })
)

/** Ready means something else on this site. */
export const readyHere = Effect.provideService(
  Page.Ready,
  Effect.asVoid(Page.waitFor(Locator.testId("app-loaded")))
)

export const patient = Effect.provideService(Page.Patience, "1 minute")

/** A locator of your own. */
export const lastRow = Locator.make("the last row", (root) => Locator.all(root, Locator.role("row")).slice(-1))

/** The button in the one row that shows a word. */
export const payOverdue = Page.click(
  Locator.role("button", { name: "Pay" }).pipe(Locator.inside(Locator.role("row").pipe(Locator.showing("overdue"))))
)

/** Every outline, wherever it is read, without the adverts. */
export const withoutAdverts = Effect.updateService(Page.Page, (page) => ({
  ...page,
  outlines: Stream.map(page.outlines, (outline) => Outline.without(outline, Locator.role("complementary")))
}))

/** One part of the page, each time it changes. */
export const price = Page.follow(Page.textOf(Locator.testId("price")))

/** A read of your own, in the page. */
export const total = (id: string) =>
  Page.evaluate(Schema.FiniteFromString, (id) => document.getElementById(id)?.textContent, id)

/** Another rhythm: a moment after 20 changes, or after 10 seconds. */
export const moments = Page.changes.pipe(Stream.groupedWithin(20, "10 seconds"), Stream.mapEffect(Moment.make))

/** One kind of event, to follow or to count. */
export const failedRequests = Page.events.pipe(Stream.filter(PageEvent.PageEvent.guards.RequestFailed))

/** Every picture, up to 600 waiting, for a recorder that mustn't miss one. */
export const everyPicture = Page.screencast.pipe(Stream.buffer({ capacity: 600, strategy: "suspend" }))

/** A move in a game on a canvas, and the picture once everything has landed. */
export const moved = Page.press("ArrowLeft").pipe(
  Effect.andThen(Page.still),
  Effect.timeoutOption("10 seconds"),
  Effect.andThen(Page.screenshot)
)

// An agent's tools

export const readOnly = Toolkit.make(BrowserTools.Look, BrowserTools.Find, BrowserTools.Screenshot)

/** A tool of your own, on whichever tab the model is on. */
const AddToCart = Tool.make("add_to_cart", {
  description: "Put a product in the cart, by its exact name.",
  parameters: Schema.Struct({ product: Schema.String }),
  success: Schema.String,
  failure: PageError.PageError,
  failureMode: "return",
  dependencies: [Page.Page]
})
export const shopping = Toolkit.merge(BrowserTools.toolkit, Toolkit.make(AddToCart))
export const shoppingLayer = Toolkit.make(AddToCart).toLayer({
  add_to_cart: ({ product }) =>
    Page.click(Locator.role("button", { name: `Add ${product}` })).pipe(Change.during, Effect.map(Change.format))
}).pipe(Layer.merge(BrowserTools.layer))

/** What the model sees, live, for a viewer: the pictures follow it from tab to tab. */
export const watchedAgent = <A, E, R>(agent: Effect.Effect<A, E, R>, show: (jpeg: Uint8Array) => Effect.Effect<void>) =>
  agent.pipe(
    Effect.raceFirst(Page.screencast.pipe(Stream.runForEach((shot) => show(shot.data)), Effect.andThen(Effect.never))),
    Effect.provide(BrowserTools.layer)
  )

// Failures and Chrome's protocol

/** Clicks the banner away if there is one. */
export const noBanner = Effect.gen(function*() {
  const [button] = yield* Page.find(Locator.role("button", { name: "Accept all" }))
  if (button) yield* Page.click(button)
})

export const orElseHome = Page.click(Locator.role("link", { name: "Account" })).pipe(
  Effect.catchReason("PageError", "NotFound", () => Page.goto("https://shop.example/account"))
)

export const cookies = Browser.send("Storage.getCookies").pipe(Effect.map(({ cookies }) => cookies))

export const inLisbon = Page.send("Emulation.setTimezoneOverride", { timezoneId: "Europe/Lisbon" })

export const socketMessages = Page.on("Network.webSocketFrameReceived").pipe(
  Stream.map((frame) => frame.response.payloadData),
  Stream.runForEach(Console.log)
)
