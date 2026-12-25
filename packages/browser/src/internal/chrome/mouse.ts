/** The mouse of a tab: it goes to what an act is for, and presses, drags or turns the wheel there. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { Page, Patience } from "../../Page.ts"
import { NotUsable, type Reason } from "../../PageError.ts"
import { Path, Scrolling } from "../../Presentation.ts"
import type { Ability } from "../document/documentTypes.ts"
import * as Keys from "../page/keys.ts"
import type { Box, Element, Point } from "../page/outlineTypes.ts"
import { PageEvent, type Tab } from "../page/pageTypes.ts"
import type { Tell } from "../page/performing.ts"
import { titled } from "../page/text.ts"
import { Held } from "../page/turns.ts"
import type { Session } from "./cdp.ts"
import type { Document } from "./document.ts"

type MouseEvent = Protocol.Input.DispatchMouseEventRequest
/** What an act is done to: an element, and a point where that was asked for instead. */
export interface Aimed {
  readonly element: Element
  readonly at: Point | undefined
}

const drags = ["dragEnter", "dragOver", "drop"] as const
const pressed = { left: 1, right: 2, middle: 4 }
const left = { button: "left", buttons: 1 } as const
export const unusable = ({ name, role }: Element, because: NotUsable["because"], by?: string) =>
  new NotUsable({ target: titled(role, name), because, ...(by !== undefined && { by }) })
/** Chrome keeps an input from the page while a window of its own is open, as one that asks for a password, and says nothing. */
export const swallowed = (element: Element) => unusable(element, "covered", "a window of Chrome's own")
/** Chrome answers once the page has dealt with an input. A page whose script goes on and on has got it all the same. */
export const givenUp = Effect.timeoutOption("5 seconds")
const isIn = ({ x, y }: Point, box: Box) =>
  x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height

export const make = (session: Session, document: Document, tell: Tell, page: () => Tab) => {
  let pointer: Point = { x: 0, y: 0 }

  /** Waits until the element can take the input, in view, and says where it is. It may be that the pointer is there now. */
  const place = Effect.fnUntraced(function*({ at, element }: Aimed, can: Ability, isThere = false) {
    if (at !== undefined) return { box: { ...at, width: 0, height: 0 }, leaves: false }
    // JSON has no number for patience without an end.
    const patience = Math.min(Duration.toMillis(yield* Patience), Number.MAX_SAFE_INTEGER)
    const placed = yield* document.ask("place", element.ref, can, patience, isThere)
    if (!("box" in placed)) return yield* unusable(element, placed.because, placed.by)
    return placed.came || !isThere ? placed : yield* swallowed(element)
  })

  const mouse = (type: MouseEvent["type"], more?: Partial<MouseEvent>) =>
    Effect.flatMap(
      Held,
      (held) =>
        givenUp(
          session.send("Input.dispatchMouseEvent", { type, ...pointer, modifiers: Keys.modifiers(held), ...more })
        )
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
    yield* moveTo((yield* place(aimed, can)).box)
    const { box, leaves } = yield* place(aimed, can, true)
    if (aimed.at === undefined && !isIn(pointer, box)) return yield* unusable(aimed.element, "moving")
    return leaves
  })
  /** Goes after what it has pressed, where the page has moved that since. */
  const follow = (aimed: Aimed) =>
    place(aimed, "show").pipe(
      Effect.provideService(Patience, 0),
      Effect.flatMap(({ box }) => isIn(pointer, box) ? Effect.void : moveTo(box)),
      Effect.ignore
    )
  /**
   * Sends it all at once, in order, and the page's script lets a press through once its release is there, so that nothing on
   * the page can change between them. But a field that loses the cursor by it may complain, and so move what is pressed. Then
   * the pointer goes `after` that, to let go there.
   */
  const press = (button: keyof typeof pressed, count: number, reached: Effect.Effect<void, Reason>, after?: Aimed) => {
    const all = Array.flatMap(Array.range(1, count), (clickCount) => [
      mouse("mousePressed", { button, buttons: pressed[button], clickCount }),
      ...(after === undefined ? [] : [follow(after)]),
      mouse("mouseReleased", { button, buttons: 0, clickCount })
    ])
    return Effect.andThen(
      reached,
      Effect.all(all, { concurrency: after === undefined ? all.length : 1, discard: true })
    )
  }
  const drag = Effect.fnUntraced(function*(from: Aimed, to: Aimed, reached: Effect.Effect<void, Reason>) {
    yield* goTo(from, "drag")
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
    yield* Effect.forEach(Option.toArray(box), ({ box }) => drop(box), { concurrency: 1, discard: true })
    yield* mouse("mouseReleased", { button: "left", buttons: 0, clickCount: 1 })
    if (Option.isNone(box)) return yield* unusable(to.element, "hidden")
  }, Effect.scoped)
  const scroll = Effect.fnUntraced(function*(by: Point, over: Aimed | undefined, reached: Effect.Effect<void, Reason>) {
    if (over !== undefined) {
      const { height, width, x, y } = (yield* place(over, "show")).box
      pointer = { x: x + width / 2, y: y + height / 2 }
    }
    const turn = yield* Scrolling
    yield* reached
    yield* turn(by).pipe(
      Stream.mapAccum(() => ({ x: 0, y: 0 }), (done, to) => [to, [{ deltaX: to.x - done.x, deltaY: to.y - done.y }]]),
      Stream.runForEach((by) => mouse("mouseWheel", by))
    )
  })

  return { place, goTo, press, drag, scroll }
}
