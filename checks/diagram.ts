/** effect-diagram's films over a page: what a recorded frame shows of both, and how the page takes the film's input. */
import { DiagramHost } from "@effect-browser/diagram"
import { Duration, Effect, HashMap, Layer, Rational, Schema, Stream } from "effect"
import { Locator, Page } from "effect-browser"
import * as Film from "effect-diagram/Film"
import { geist } from "effect-diagram/fonts/geist"
import * as Host from "effect-diagram/Host"
import * as DiagramPage from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import { Base64 } from "effect/encoding"
import { HttpServerResponse } from "effect/http"
import { html, is, pages, runAll } from "./harness.ts"

const Words = Schema.Array(Schema.String)
const size = { width: 400, height: 300 }
/** Goes there with a host around it, in a window as large as the films. */
const visit = (address: string) => Effect.andThen(Page.resize(size), Page.goto(address))
const hosted = Effect.provide(DiagramHost.layer)

/** What a picture shows at some places, each a share of its width and one of its height, as the page decodes it. */
const colours = (png: Uint8Array, places: ReadonlyArray<readonly [x: number, y: number]>) =>
  Page.evaluate(
    Words,
    async (base64, places) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const all = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
      const context = new OffscreenCanvas(all.width, all.height).getContext("2d")!
      context.drawImage(all, 0, 0)
      const names = ["black", "blue", "green", "2", "red", "5", "6", "white"]
      return places.map(([x, y]) => {
        const at = [Math.floor(all.width * x), Math.floor(all.height * y)] as const
        const [red, green, blue] = context.getImageData(...at, 1, 1).data
        return names[(red! > 127 ? 4 : 0) + (green! > 127 ? 2 : 0) + (blue! > 127 ? 1 : 0)]
      })
    },
    Base64.encode(png),
    places
  )

/** A rectangle of a film: from its left and its top, so wide and so high. */
const box = (id: string, fill: string, [x, y, width, height]: [number, number, number, number]): Scene.Mark => ({
  _tag: "Rect",
  id,
  role: "note",
  x,
  y,
  width,
  height,
  paint: { fill }
})
const picture = (...marks: ReadonlyArray<Scene.Mark>) => Scene.overlay(Scene.empty(size.width, size.height), marks)
const contact = (fact: Script.ContactFact, frame = 0, point?: DiagramPage.Point): Script.Contact => ({
  fact,
  index: 0,
  time: Duration.millis(frame * 500),
  frame: Script.Frame.make(frame),
  force: 0,
  ...(point !== undefined && { point })
})
/** A film of four frames, half a second apart. That is longer than a frame takes to record. */
const film = (scene: Scene.Scene, ...contacts: ReadonlyArray<Script.Contact>) =>
  Film.make({
    ...size,
    cast: [{
      name: "callout",
      rate: Rational.makeUnsafe(2n, 1n),
      duration: Duration.millis(1500),
      moments: [],
      contacts,
      spans: [],
      scene: () => Effect.succeed(scene),
      point: () => Effect.succeedNone
    }]
  })
const frame = (scene: Scene.Scene, scroll = 0): Film.Frame => ({
  index: 0,
  time: Duration.zero,
  scene,
  scroll,
  poses: [],
  cues: []
})

await runAll({
  "a callout beside a button, and a press": Effect.gen(function*() {
    yield* visit("https://shop.example/")
    const { parts } = yield* (yield* DiagramPage.Page).now
    const { box: buy, label } = yield* Effect.fromOption(HashMap.get(parts, "buy"))
    const callout = picture(box("callout", "#f00", [buy.x + buy.width, 0, 200, 150]), {
      _tag: "Text",
      id: "words",
      role: "note",
      x: buy.x + buy.width + 20,
      y: 40,
      lines: ["Press here"],
      widths: [70],
      font: { family: geist.family, size: 14 },
      anchor: "start",
      paint: { fill: "#fff" }
    })
    const images = yield* Film.record(film(callout, contact({ _tag: "Pressed", part: "buy" }, 1))).pipe(
      Stream.map(({ image }) => image),
      Stream.runCollect
    )
    // The button, the callout, and what the page shows 1.25 seconds after the press.
    const seen = yield* Effect.forEach(images, (image) => colours(image, [[0.25, 0.9], [0.75, 0.4], [0.75, 0.9]]), {
      concurrency: 1
    })
    const fonts = yield* Page.evaluate(Words, () => Array.from(document.fonts, ({ family, status }) => family + status))
    return is([label, seen, fonts.map((font) => font.replaceAll("\"", ""))], [
      "Buy",
      [["black", "red", "blue"], ["green", "red", "blue"], ["green", "red", "blue"], ["green", "red", "white"]],
      ["Geist EDloaded"]
    ])
  }).pipe(
    hosted,
    Effect.provideService(DiagramHost.Drawing, { fonts: [geist] }),
    pages({
      "shop.example/": html(
        "Shop",
        `<style>body{margin:0;background:#00f}button{position:absolute;left:0;top:0;width:200px;height:300px;border:0;
          background:#000;color:#fff}</style><button data-testid="buy">Buy</button>
        <script>
          document.querySelector("button").onclick = ({ target }) => {
            target.style.background = "#0f0"
            setTimeout(() => document.body.style.background = "#fff", 1250)
          }
        </script>`
      )
    })
  ),
  "a transition, half way": Effect.gen(function*() {
    yield* visit("https://shop.example/")
    const clock = yield* Host.PageClock
    const left = Page.evaluate(Schema.Finite, () => document.querySelector("div")!.getBoundingClientRect().left)
    yield* clock.hold
    yield* Page.evaluate(Schema.Void, () => {
      document.querySelector("div")!.style.left = "200px"
    })
    // It begins with the step that finds it.
    yield* clock.step(Duration.zero)
    yield* clock.step(Duration.seconds(10))
    const half = yield* left
    yield* clock.step(Duration.seconds(20))
    const whole = yield* left
    yield* clock.release
    return is([half, whole], [100, 200])
  }).pipe(
    hosted,
    pages({
      "shop.example/": html(
        "Shop",
        `<style>div{position:absolute;left:0;transition:left 20s linear}</style><div>It moves</div>`
      )
    })
  ),
  "a camera, over a page that is scrolled": Effect.gen(function*() {
    yield* visit("https://shop.example/")
    const { capture } = yield* Host.Capture
    const marks = picture(box("mark", "#00f", [300, 225, 100, 75]))
    // The right lower quarter of the window, twice as large.
    const close = yield* capture(frame({ ...marks, camera: [2, 0, 0, 2, -400, -300] }, 1000))
    const whole = yield* capture(frame(marks, 1000))
    const seen = [
      yield* colours(close, [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75]]),
      yield* colours(whole, [[0.25, 0.25], [0.6, 0.6], [0.9, 0.9]])
    ]
    // A PNG says how large it is in these bytes.
    const isAsLarge = String(close.slice(16, 24)) === String(whole.slice(16, 24))
    const far = yield* Effect.flip(capture(frame(marks, 9000)))
    return is([seen, isAsLarge, far.reason], [
      [["red", "white", "blue"], ["white", "red", "blue"]],
      true,
      "the film scrolls to 9000 px, and the page goes no nearer than 2700 px"
    ])
  }).pipe(
    hosted,
    pages({
      "shop.example/": html(
        "Shop",
        `<style>body{margin:0;height:3000px}div{position:absolute;left:200px;top:1150px;width:100px;height:75px;
          background:#f00}</style><div></div>`
      )
    })
  ),
  "a page that forbids styles, and a dialog over it": Effect.gen(function*() {
    yield* visit("https://shop.example/")
    const { capture } = yield* Host.Capture
    const image = yield* capture(frame(picture(box("mark", "#f00", [150, 100, 100, 100]))))
    return is(yield* colours(image, [[0.5, 0.5]]), ["red"])
  }).pipe(
    hosted,
    pages({
      "shop.example/": HttpServerResponse.setHeader(
        html(
          "Shop",
          `<dialog><h1>Welcome to the shop</h1><p>It has all that you need.</p></dialog>
          <script>document.querySelector("dialog").showModal()</script>`
        ),
        "content-security-policy",
        "style-src 'none'"
      )
    })
  ),
  "something carried from place to place": Effect.gen(function*() {
    yield* visit("https://shop.example/")
    const input = yield* Host.Input
    yield* (yield* Host.Screen).show(frame(picture(), 100))
    yield* input.perform(contact({ _tag: "Held", part: "teapot" }, 0, { x: 60, y: 160 }))
    yield* input.move({ x: 130, y: 250 })
    yield* input.perform(contact({ _tag: "Dropped", part: "teapot", into: "basket" }))
    const said = yield* Page.evaluate(Words, () => Reflect.get(globalThis, "said"))
    return is(said, ["pointerdown 60,60", "pointermove 130,150", "pointermove 230,230", "pointerup 230,230"])
  }).pipe(
    hosted,
    pages({
      "shop.example/": html(
        "Shop",
        `<style>body{height:2000px}div{position:absolute;background:#000}</style>
        <div data-testid="teapot" style="left:50px;top:150px;width:40px;height:40px">Teapot</div>
        <div data-testid="basket" style="left:200px;top:300px;width:60px;height:60px">Basket</div>
        <script>
          var said = []
          for (const type of ["pointerdown", "pointermove", "pointerup"]) {
            addEventListener(type, ({ buttons, clientX, clientY }) => {
              if (type !== "pointermove" || buttons === 1) said.push(type + " " + clientX + "," + clientY)
            })
          }
        </script>`
      )
    })
  ),
  "a press that leads to another page": Effect.gen(function*() {
    yield* visit("https://shop.example/")
    const callout = picture(box("mark", "#f00", [200, 0, 200, 300]))
    const images = yield* Film.record(film(callout, contact({ _tag: "Pressed", part: "next" }, 1))).pipe(
      Stream.map(({ image }) => image),
      Stream.runCollect
    )
    const seen = yield* Effect.forEach(images, (image) => colours(image, [[0.25, 0.9], [0.75, 0.9]]), {
      concurrency: 1
    })
    return is(seen, [["white", "red"], ["blue", "red"], ["blue", "red"], ["blue", "red"]])
  }).pipe(
    Effect.provide(
      DiagramHost.layer.pipe(Layer.provide(Layer.succeed(DiagramHost.Parts, { next: Locator.role("link") })))
    ),
    pages({
      "shop.example/": html("Shop", `<a href="/next">Next</a>`),
      "shop.example/next": html("Next", `<style>body{background:#00f}</style>Here it is`)
    })
  )
})
