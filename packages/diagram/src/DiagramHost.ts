/**
 * What effect-diagram asks of the page it plays over, given by the page at hand. `Film.record` holds the page's own
 * time, so the page and what is drawn over it stay in step however long a picture takes. The film's input goes through
 * `Page`, so guards see it. Its pictures are PNG, in the screen's own pixels.
 */
import type { Locator } from "effect-browser/Locator"
import * as Page from "effect-browser/Page"
import type { PageError } from "effect-browser/PageError"
import type { Frame } from "effect-diagram/Film"
import { Capture, Changes, HostError, Input, PageClock, Screen } from "effect-diagram/Host"
import * as DiagramPage from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as Svg from "effect-diagram/Svg"
import type { FontFace } from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Equal from "effect/Equal"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Locators from "effect/ui/testing/Locator"
import { ask, install } from "./internal/pageTime.ts"
import { addFonts, clear, draw, type Font, view } from "./internal/picture.ts"

type Point = DiagramPage.Point
type Box = DiagramPage.Box

/**
 * Elements by the names that a script gives its parts: `{ total: Locator.role("status") }`. An element with a
 * `data-testid` is a part by that name already. A name that means no element, or several, is no part of the page.
 */
export const Parts = /*#__PURE__*/ Context.Reference<Readonly<Record<string, Locator>>>(
  "effect-browser/DiagramHost/Parts",
  { defaultValue: () => ({}) }
)
/** How films are drawn. Without the `fonts` that a scene was measured in, the computer's own stand in for them. */
export const Drawing = /*#__PURE__*/ Context.Reference<
  Pick<Svg.Options, "images" | "scheme"> & { readonly fonts?: ReadonlyArray<FontFace> | undefined }
>("effect-browser/DiagramHost/Drawing", { defaultValue: () => ({}) })

const failure = (operation: HostError["operation"], reason: string) => new HostError({ operation, reason })
const fontOf = ({ family, src, style, weight }: FontFace): Font => ({
  family,
  style,
  weight: Array.join(Array.map(Array.ensure(weight), (one) => `${one}`), " "),
  file: String.replace(src, /^[^,]*,/, "")
})

/** Asks the document at hand, and where that goes away meanwhile, the next one. */
const again = <A>(asked: Effect.Effect<A, PageError | Schema.SchemaError, Page.Page>) =>
  Effect.retry(asked, {
    while: (error) =>
      error._tag === "PageError" && error.reason._tag === "CommandFailed" && /context|navigated/i.test(error.message),
    schedule: Schedule.spaced("20 millis"),
    times: 100
  })

// Places. A film's are on the document, and those of outlines and input are in the window.

const seen = /*#__PURE__*/ again(/*#__PURE__*/ Page.evaluate(DiagramPage.Box, view))
const inWindow = ({ x, y }: Point, window: Box): Point => ({ x: x - window.x, y: y - window.y })
const isIn = ({ x, y }: Point, box: Box) =>
  x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height

/** The page as a plan reads it. */
const read = /*#__PURE__*/ Effect.fnUntraced(function*(named: (part: string) => Locator, names: ReadonlyArray<string>) {
  // The boxes and the window's place come one after the other, so nothing may scroll between them.
  const { root, window } = yield* Effect.gen(function*() {
    const before = yield* seen
    const { root } = yield* Page.outline
    const window = yield* seen
    return { root, window, isStill: Equal.equals(before, window) }
  }).pipe(Effect.repeat({ until: ({ isStill }) => isStill, times: 20 }))
  const ids = Array.flatMap(Locators.elements(root), ({ attrs }) => Array.fromNullishOr(attrs["data-testid"]))
  const parts = HashMap.fromIterable(Array.flatMap(Array.dedupe([...names, ...ids]), (part) => {
    const [node, ...others] = named(part).all(root)
    if (node === undefined || others.length > 0) return []
    const { box, name } = node
    const shape: DiagramPage.Shape = {
      box: { ...box, x: box.x + window.x, y: box.y + window.y },
      label: name === "" ? String.trim(Locators.textOf(node)) : name
    }
    return [[part, shape] as const]
  }))
  return { parts, surfaces: DiagramPage.tops(parts), view: window }
})
/** What a contact touches: its own point where that is on the part and shows, and otherwise the part, in its middle. */
const touched = /*#__PURE__*/ Effect.fnUntraced(function*(part: Locator, point: Point | undefined) {
  if (point === undefined) return part
  const window = yield* seen
  const at = inWindow(point, window)
  const isOnPart = Array.some(yield* Page.find(part), ({ box }) => isIn(at, box))
  return isOnPart && isIn(point, window) ? at : part
})
const middleOf = (on: Locator | Point): Effect.Effect<Point, PageError, Page.Page> =>
  "x" in on
    ? Effect.succeed(on)
    : Effect.map(Page.waitFor(on), ({ box }) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 }))

/** The whole window, or a part of the document. */
const pictureOf = (clip: Box & { readonly scale: number } | undefined) =>
  Page.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, ...(clip !== undefined && { clip }) })
    .pipe(
      Effect.timeout("10 seconds"),
      // Chrome never answers for a document that goes away meanwhile. Asked again, it pictures the next one.
      Effect.retry({ while: ({ _tag }) => _tag === "TimeoutError", times: 1 }),
      Effect.flatMap(({ data }) => Effect.fromResult(Base64.decode(data)))
    )

const make = /*#__PURE__*/ Effect.gen(function*() {
  const page = yield* Page.Page
  const parts = yield* Parts
  const { fonts = [], ...look } = yield* Drawing
  const named = (part: string) => Option.getOrElse(Record.get(parts, part), () => Locators.testId(part))
  const here = Effect.provideService(Page.Page, page)
  /** Works on this page, and fails as a host does. */
  const hosted = <A, E extends { readonly message: string }>(
    operation: HostError["operation"],
    effect: Effect.Effect<A, E, Page.Page>
  ) => Effect.mapError(here(effect), ({ message }) => failure(operation, message))
  const clock = (what: "hold" | "step" | "release", time: number) =>
    again(Page.evaluate(Schema.Unknown, ask, what, time))

  yield* Page.addInitScript(install, false)
  yield* Page.evaluate(Schema.Unknown, install, true)
  if (fonts.length > 0) {
    yield* Page.addInitScript(addFonts, Array.map(fonts, fontOf))
    yield* Page.evaluate(Schema.Unknown, addFonts, Array.map(fonts, fontOf))
  }
  yield* Effect.addFinalizer(() =>
    Effect.ignore(here(Effect.andThen(Page.evaluate(Schema.Unknown, clear), clock("release", 0))))
  )

  const show = Effect.fnUntraced(function*({ poses, scene, scroll }: Frame) {
    if (poses.length > 0) return yield* failure("show", "it poses elements of the page, which this host can't do")
    const svg = Svg.write({ ...scene, camera: undefined }, { ...look, background: "transparent", font: "none" })
    const window = yield* hosted("show", again(Page.evaluate(DiagramPage.Box, draw, svg, scroll)))
    if (Math.abs(window.y - scroll) <= 1) return window
    return yield* failure("show", `the film scrolls to ${scroll} px, and the page goes no nearer than ${window.y} px`)
  })
  const capture = Effect.fnUntraced(function*(frame: Frame) {
    // The page may have scrolled since it was shown, or be another one by now.
    const window = yield* show(frame)
    const { camera = [1, 0, 0, 1, 0, 0], height, width } = frame.scene
    const [scale, down, across, tall, left, top] = camera
    if (down !== 0 || across !== 0 || scale !== tall) return yield* failure("capture", "its camera turns or stretches")
    if (width > window.width || height > window.height) {
      const sizes = `the film is ${width}x${height} and the window only ${window.width}x${window.height}`
      return yield* failure("capture", `${sizes}: Page.resize it before the film is planned`)
    }
    const isWhole = scale === 1 && left === 0 && top === 0 && width === window.width && height === window.height
    const clip = {
      x: window.x - left / scale,
      y: window.y - top / scale,
      width: width / scale,
      height: height / scale,
      scale
    }
    return yield* hosted("capture", pictureOf(isWhole ? undefined : clip))
  })

  /** Where the pointer is while it holds something. Guards hear of the way there: `Page` has no act for the rest. */
  let grip: Point = { x: 0, y: 0 }
  const mouse = Effect.fnUntraced(function*(type: "mousePressed" | "mouseMoved" | "mouseReleased", to: Point) {
    grip = to
    const buttons = type === "mouseReleased" ? 0 : 1
    const clickCount = type === "mouseMoved" ? 0 : 1
    yield* Page.send("Input.dispatchMouseEvent", { type, ...to, button: "left", buttons, clickCount })
  })
  const carry = (point: Point) => Effect.flatMap(seen, (window) => mouse("mouseMoved", inWindow(point, window)))
  const perform = ({ fact, point }: Script.Contact) =>
    Script.ContactFact.match(fact, {
      Hovered: ({ part }) => Effect.flatMap(touched(named(part), point), Page.hover),
      Pressed: ({ clicks, part }) =>
        Effect.flatMap(touched(named(part), point), (on) => Page.click(on, { count: clicks })),
      Typed: ({ part, text }) => Page.fill(named(part), text),
      Scrolled: ({ to }) => Page.scroll({ over: named(to) }),
      Held: Effect.fnUntraced(function*({ part }) {
        const on = yield* touched(named(part), point)
        yield* Page.hover(on)
        yield* mouse("mousePressed", yield* middleOf(on))
      }),
      Dropped: Effect.fnUntraced(function*({ into }) {
        if (into !== undefined) yield* mouse("mouseMoved", yield* middleOf(yield* touched(named(into), point)))
        else if (point !== undefined) yield* carry(point)
        yield* mouse("mouseReleased", grip)
      })
    })

  let isHeld = false
  const quiet = Effect.suspend(() => isHeld ? Page.settled : Effect.void)
  /** The film's time at its last step. */
  let last = 0
  const hold = Effect.gen(function*() {
    isHeld = true
    last = 0
    if ((yield* clock("hold", last)) !== true) return
    yield* Effect.logWarning(
      "This page began before DiagramHost.layer was there, so timers it had set by then go on in real time. " +
        "Provide the layer around Page.goto."
    )
  })
  const step = Effect.fnUntraced(function*(time: number) {
    // Another document has come, in real time. It gets to load, and goes on from where the film is.
    if ((yield* clock("step", time)) !== true) {
      yield* Page.settled
      yield* clock("hold", last)
      yield* clock("step", time)
    }
    last = time
  })

  /** Waits for a change of what a part says or holds, and gives the page's time then: since the hold, if it is held. */
  const next = Effect.fnUntraced(function*(part: string) {
    const says = Effect.map(
      Page.find(named(part)),
      (found) => Array.map(found, (node) => [Locators.textOf(node), node.attrs, node.props])
    )
    yield* Page.follow(says).pipe(Stream.drop(1), Stream.runHead)
    return Duration.millis(yield* Page.evaluate(Schema.Finite, ask, "now", 0))
  })
  const snapshot = here(read(named, Record.keys(parts)))

  return Context.make(Screen, Screen.of({ show: (frame) => Effect.asVoid(show(frame)) })).pipe(
    Context.add(Capture, Capture.of({ capture })),
    Context.add(
      Input,
      Input.of({
        // No time passes in a film that is recorded, so what the contact asks the network for is there with it.
        perform: (contact) => hosted("perform", Effect.andThen(perform(contact), quiet)),
        move: (point) => hosted("move", carry(point))
      })
    ),
    Context.add(
      PageClock,
      PageClock.of({
        hold: hosted("hold", hold),
        step: (to) => hosted("step", step(Duration.toMillis(to))),
        release: hosted(
          "release",
          Effect.suspend(() => {
            isHeld = false
            return Effect.asVoid(clock("release", 0))
          })
        )
      })
    ),
    Context.add(Changes, Changes.of({ next: (part) => hosted("changes", next(part)) })),
    Context.add(
      DiagramPage.Page,
      DiagramPage.Page.of({
        // The contract knows no failure here.
        now: Effect.orDie(snapshot),
        changes: page.outlines.pipe(
          Stream.debounce("100 millis"),
          Stream.mapEffect(() => snapshot),
          Stream.changes,
          Stream.mapError(({ message }) => new DiagramPage.PageError({ reason: message }))
        )
      })
    )
  )
})

/**
 * All that effect-diagram asks of the page it plays over. Provide it around `Page.goto`: a page that began before it
 * keeps the timers it had set in real time, and a warning says so.
 */
export const layer: Layer.Layer<
  Screen | Input | PageClock | Capture | Changes | DiagramPage.Page,
  PageError,
  Page.Page
> = /*#__PURE__*/ Layer.effectContext(/*#__PURE__*/ Effect.catchTag(make, "SchemaError", Effect.die))
