/** Does acts in a tab with a mouse and a keyboard, as a person does. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { Page, Patience } from "../../Page.ts"
import { NotFound, NotLoaded, NotUsable, type Reason } from "../../PageError.ts"
import { Path, Scrolling, Typing } from "../../Presentation.ts"
import type { Ability } from "../document/documentTypes.ts"
import { Act } from "../page/actTypes.ts"
import { withoutSecrets } from "../page/addresses.ts"
import * as Keys from "../page/keys.ts"
import type { Box, Element, Point } from "../page/outlineTypes.ts"
import { PageEvent, type Tab } from "../page/pageTypes.ts"
import type { Doing, Tell } from "../page/performing.ts"
import { quoted, titled } from "../page/text.ts"
import { Held } from "../page/turns.ts"
import type { Session } from "./cdp.ts"
import type { Document } from "./document.ts"

type MouseEvent = Protocol.Input.DispatchMouseEventRequest
/** What an act is done to: an element, and a point where that was asked for instead. */
interface Aimed {
  readonly element: Element
  readonly at: Point | undefined
}

const isLoad = /*#__PURE__*/ Act.isAnyOf(["Goto", "Back", "Reload"])
/** Acts that are nothing unless the page gets what is pressed. A field to fill gets the cursor without that. */
const isPress = /*#__PURE__*/ Act.isAnyOf(["Click", "Drag", "Type", "Press"])
const drags = ["dragEnter", "dragOver", "drop"] as const
const pressed = { left: 1, right: 2, middle: 4 }
const left = { button: "left", buttons: 1 } as const
const spot = ({ x, y }: Point): Box => ({ x, y, width: 0, height: 0 })
const unusable = ({ name, role }: Element, because: NotUsable["because"], by?: string) =>
  new NotUsable({ target: titled(role, name), because, ...(by !== undefined && { by }) })
/** Chrome keeps an input from the page while a window of its own is open, as one that asks for a password, and says nothing. */
const swallowed = (element: Element) => unusable(element, "covered", "a window of Chrome's own")
const isIn = ({ x, y }: Point, box: Box) =>
  x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height

export const make = (
  session: Session,
  document: Document,
  tell: Tell,
  page: () => Tab
): Doing["carryOut"] => {
  let pointer: Point = { x: 0, y: 0 }

  /** Waits until the element can take the input, in view, and says where it is. It may be that the pointer is there now. */
  const place = Effect.fnUntraced(
    function*({ at, element }: Aimed, can: Ability, isThere = false): Effect.fn.Return<Box, Reason> {
      if (at !== undefined) return spot(at)
      const placed = yield* document.ask("place", element.ref, can, Duration.toMillis(yield* Patience), isThere)
      if (!("box" in placed)) return yield* unusable(element, placed.because, placed.by)
      return placed.came || !isThere ? placed.box : yield* swallowed(element)
    }
  )

  // The mouse

  const mouse = (type: MouseEvent["type"], more?: Partial<MouseEvent>) =>
    Effect.flatMap(
      Held,
      (held) => session.send("Input.dispatchMouseEvent", { type, ...pointer, modifiers: Keys.modifiers(held), ...more })
    )
  const moveTo = (box: Box, more?: Partial<MouseEvent>) =>
    Effect.flatMap(Path, (way) =>
      way(pointer, box).pipe(
        Stream.provideService(Page, page()),
        Stream.runForEach((to) => {
          pointer = to
          return Effect.andThen(
            mouse("mouseMoved", more),
            tell((on) => PageEvent.cases.PointerMoved.make({ ...on, to }))
          )
        })
      ))
  /** Goes there, and once there makes sure that it hasn't moved on the way. */
  const goTo = Effect.fnUntraced(function*(aimed: Aimed, can: Ability = "click") {
    yield* moveTo(yield* place(aimed, can))
    const now = yield* place(aimed, can, true)
    if (aimed.at === undefined && !isIn(pointer, now)) return yield* unusable(aimed.element, "moving")
  })
  /** Sends it all at once, in order, so that nothing on the page can move between a press and its release. */
  const press = (button: "left" | "right" | "middle", count: number, reached: Effect.Effect<void>) => {
    const all = Array.flatMap(Array.range(1, count), (clickCount) => [
      mouse("mousePressed", { button, buttons: pressed[button], clickCount }),
      mouse("mouseReleased", { button, buttons: 0, clickCount })
    ])
    return Effect.andThen(reached, Effect.all(all, { concurrency: all.length, discard: true }))
  }
  const drag = Effect.fnUntraced(function*(from: Aimed, to: Aimed, reached: Effect.Effect<void>) {
    yield* goTo(from)
    yield* reached
    yield* Effect.addFinalizer(() => session.tell("Input.setInterceptDrags", { enabled: false }))
    yield* session.send("Input.setInterceptDrags", { enabled: true })
    const caught = yield* Effect.forkScoped(Stream.runHead(session.on("Input.dragIntercepted")), {
      startImmediately: true
    })
    yield* mouse("mousePressed", { ...left, clickCount: 1 })
    pointer = { x: pointer.x + 5, y: pointer.y + 5 }
    yield* mouse("mouseMoved", left)
    const drop = Effect.fnUntraced(function*(box: Box) {
      yield* moveTo(box, left)
      const dragged = yield* Effect.timeoutOption(Fiber.join(caught), "50 millis")
      if (Option.isNone(dragged) || Option.isNone(dragged.value)) return
      const { data } = dragged.value.value
      yield* Effect.forEach(drags, (type) => session.send("Input.dispatchDragEvent", { type, ...pointer, data }), {
        concurrency: 1,
        discard: true
      })
    })
    // What it is dragged to may go away once it is under way. It has to let go all the same.
    const box = yield* Effect.option(Effect.provideService(place(to, "show"), Patience, "1 second"))
    yield* Effect.forEach(Option.toArray(box), drop, { concurrency: 1, discard: true })
    yield* mouse("mouseReleased", { button: "left", buttons: 0, clickCount: 1 })
    if (Option.isNone(box)) return yield* unusable(to.element, "hidden")
  }, Effect.scoped)
  const scroll = Effect.fnUntraced(function*(by: Point, over: Aimed | undefined, reached: Effect.Effect<void>) {
    if (over !== undefined) {
      const { height, width, x, y } = yield* place(over, "show")
      pointer = { x: x + width / 2, y: y + height / 2 }
    }
    const turn = yield* Scrolling
    yield* reached
    yield* turn(by).pipe(
      Stream.mapAccum(() => ({ x: 0, y: 0 }), (done, to) => [to, [{ deltaX: to.x - done.x, deltaY: to.y - done.y }]]),
      Stream.runForEach((by) => mouse("mouseWheel", by))
    )
  })

  // The keyboard

  const hold = (keys: ReadonlyArray<string>, held: ReadonlyArray<string>) =>
    Keys.hold((event) => session.send("Input.dispatchKeyEvent", event), keys, held)
  const chord = Effect.fnUntraced(function*(keys: string, reached: Effect.Effect<void>) {
    const all = yield* Keys.chord(keys)
    yield* reached
    yield* hold(all, yield* Held)(Effect.void)
  })
  const write = Effect.fnUntraced(function*(text: string, isSecret: boolean) {
    const typing = yield* Typing
    // The pieces of a secret come as bullets, so what is typed is counted off from the text itself.
    const letters = Array.fromIterable(text)
    yield* typing(isSecret ? String.repeat("•", letters.length) : text).pipe(
      Stream.mapAccum(() => 0, (from, piece) => {
        const to = from + Array.fromIterable(piece).length
        return [to, [Array.join(letters.slice(from, to), "")]]
      }),
      Stream.runForEach((piece) =>
        piece.length === 1 && piece !== "\n"
          ? hold([piece], [])(Effect.void)
          : session.send("Input.insertText", { text: piece })
      )
    )
  })
  const open = (text: string | Redacted.Redacted) => Redacted.isRedacted(text) ? Redacted.value(text) : text
  /** Where no field has the cursor, the page may still listen for the keys, as a game does. */
  const type = Effect.fnUntraced(
    function*(element: Element, text: string | Redacted.Redacted, reached: Effect.Effect<void>) {
      const unfit = yield* document.ask("unfit", element.ref, "fill")
      const isField = unfit === undefined
      const presses = !isField && /[ \n]/.test(open(text))
      if (unfit === "disabled" || presses && (yield* document.ask("unfit", element.ref, "type")) !== undefined) {
        return yield* unusable(element, unfit ?? "wrong kind")
      }
      yield* reached
      if (isField) return yield* write(open(text), Redacted.isRedacted(text))
      yield* Effect.forEach(open(text), (letter) => hold([letter === "\n" ? "Enter" : letter], [])(Effect.void), {
        concurrency: 1,
        discard: true
      })
    }
  )
  const fill = Effect.fnUntraced(
    function*(field: Aimed, written: string | Redacted.Redacted, reached: Effect.Effect<void>) {
      const isSecret = Redacted.isRedacted(written)
      const text = open(written)
      const { ref } = field.element
      yield* goTo(field, "fill")
      yield* press("left", 1, reached)
      if (field.at !== undefined) {
        yield* session.send("Input.dispatchKeyEvent", { type: "rawKeyDown", commands: ["selectAll"] })
      } else if ((yield* document.ask("focus", ref, isSecret)) === "value") {
        return yield* document.ask("set", ref, text)
      }
      yield* text === "" ? document.ask("clear") : write(text, isSecret)
    }
  )

  // The rest

  const goto = Effect.fnUntraced(function*(url: string, reached: Effect.Effect<void>) {
    const { errorText = "" } = yield* session.send("Page.navigate", { url }).pipe(
      Effect.catchTag("CommandFailed", ({ message }) => Effect.succeed({ errorText: message }))
    )
    if (errorText !== "") return yield* new NotLoaded({ url: withoutSecrets(url), why: errorText })
    yield* reached
  })
  const back = Effect.fnUntraced(function*(reached: Effect.Effect<void>) {
    const { currentIndex, entries } = yield* session.send("Page.getNavigationHistory")
    const before = entries[currentIndex - 1]
    if (before === undefined) return yield* new NotLoaded({ url: "the page before this one", why: "there is none" })
    yield* reached
    yield* document.begun(session.send("Page.navigateToHistoryEntry", { entryId: before.id }))
  })
  const select = Effect.fnUntraced(
    function*(field: Aimed, options: ReadonlyArray<string>, reached: Effect.Effect<void>) {
      yield* place(field, "select")
      yield* reached
      const labels = yield* document.ask("choose", field.element.ref, options)
      if (labels === undefined) return
      const target = `the option ${Array.join(Array.map(options, quoted), ", ")}`
      return yield* new NotFound({ target, closest: Array.take(labels, 10) })
    }
  )

  return Effect.fnUntraced(function*(act, points, reached): Effect.fn.Return<void, Reason> {
    const aimed = (element: Element): Aimed => ({ element, at: points.on })
    yield* Act.match(act, {
      Goto: ({ to }) => goto(to, reached),
      Back: () => back(reached),
      Reload: () => Effect.andThen(reached, document.begun(session.send("Page.reload"))),
      Click: ({ button, count, element }) => Effect.andThen(goTo(aimed(element)), press(button, count, reached)),
      Hover: ({ element }) => Effect.andThen(reached, goTo(aimed(element))),
      Drag: ({ element, to }) => drag(aimed(element), { element: to, at: points.to }, reached),
      Fill: ({ element, text }) => fill(aimed(element), text, reached),
      Type: ({ element, text }) => type(element, text, reached),
      Press: ({ keys }) => chord(keys, reached),
      Scroll: ({ by, over }) => scroll(by, over && aimed(over), reached),
      Select: ({ element, options }) => select(aimed(element), options, reached)
    })
    if (isLoad(act)) return
    const arrival = yield* document.shown
    if (!isPress(act) || act._tag === "Type" && open(act.text) === "") return
    if (arrival === "lost") return yield* swallowed(act.element)
    if (arrival === "strayed") return yield* unusable(act.element, "moving")
  })
}
