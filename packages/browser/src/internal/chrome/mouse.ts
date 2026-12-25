/** The mouse of a tab: it goes to what an act is for, and presses, drags or turns the wheel there. */
import * as Input from "@effect-browser/cdp/Input"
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
import { ending } from "../page/ending.ts"
import * as Keys from "../page/keys.ts"
import type { Box, Element, Point } from "../page/outlineTypes.ts"
import { PageEvent, type Tab } from "../page/pageTypes.ts"
import type { Tell } from "../page/performing.ts"
import { titled } from "../page/text.ts"
import { Held } from "../page/turns.ts"
import type { Document } from "./document.ts"
import type { Session } from "./session.ts"

type MouseEvent = Protocol.Input.DispatchMouseEventRequest
/** What an act is done to: an element, and a point where that was asked for instead. */
export interface Aimed {
  readonly element: Element
  readonly at: Point | undefined
}

const drops = ["dragEnter", "dragOver", "drop"] as const
const pressed = { left: 1, right: 2, middle: 4 }
const left = { button: "left", buttons: 1 } as const
export const unusable = ({ name, role }: Element, because: NotUsable["because"], by?: string) =>
  new NotUsable({ target: titled(role, name), because, ...(by !== undefined && { by }) })
/** Chrome keeps an input from the page while a window of its own is open, as one that asks for a password, and says nothing. */
export const swallowed = (element: Element) => unusable(element, "covered", "a window of Chrome's own")
const isIn = ({ x, y }: Point, box: Box) =>
  x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height

export const make = (session: Session, document: Document, tell: Tell, page: () => Tab) => {
  let pointer: Point = { x: 0, y: 0 }

  /** Waits until the element can take the input, in view, and says where it is. It may be that the pointer is there now. */
  const place = Effect.fnUntraced(function*({ at, element }: Aimed, can: Ability, isThere = false) {
    if (at !== undefined) return { box: { ...at, width: 0, height: 0 }, came: true, leaves: false }
    // JSON has no number for patience without an end.
    const patience = Math.min(Duration.toMillis(yield* Patience), Number.MAX_SAFE_INTEGER)
    const placed = yield* document.ask("place", element.ref, can, patience, isThere)
    return "box" in placed ? placed : yield* unusable(element, placed.because, placed.by)
  })

  const mouse = (type: MouseEvent["type"], more?: Partial<MouseEvent>) =>
    Effect.flatMap(
      Held,
      (held) => session.input(Input.dispatchMouseEvent({ type, ...pointer, modifiers: Keys.modifiers(held), ...more }))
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
  /**
   * Goes there, and has `reached` judge the page, which can take a while. So only then it makes sure that nothing has moved,
   * and the press has to follow at once: the page's script keeps it from anything else, but not for longer than a second.
   */
  const goTo = Effect.fnUntraced(function*(aimed: Aimed, can: Ability, reached: Effect.Effect<void, Reason>) {
    const { at, element } = aimed
    const { box } = yield* place(aimed, can)
    // A page may draw anew what the pointer moves over. Moved to the same point again, it would never find that as it was.
    if (at === undefined || Math.hypot(at.x - pointer.x, at.y - pointer.y) > 0.01) yield* moveTo(box)
    yield* reached
    if (at !== undefined) {
      const isAsFound = yield* document.ask("arm", at.x, at.y, can !== "drag")
      return isAsFound ? false : yield* unusable(element, "moving")
    }
    const look = place(aimed, can, true)
    const glance = Effect.provideService(look, Patience, 0)
    const now = yield* glance.pipe(
      // With the pointer there, something may cover it for a moment. After such a wait the page has to be judged again.
      Effect.catchTag(
        "NotUsable",
        () =>
          Effect.flatMap(look, ({ came }) => Effect.andThen(reached, Effect.map(glance, (now) => ({ ...now, came }))))
      )
    )
    if (!now.came) return yield* swallowed(element)
    return isIn(pointer, now.box) ? now.leaves : yield* unusable(element, "moving")
  })
  /** Goes there and presses nothing. At a point it doesn't matter what is there by then. */
  const hover = (aimed: Aimed) =>
    aimed.at === undefined
      ? Effect.asVoid(goTo(aimed, "click", Effect.void))
      : Effect.flatMap(place(aimed, "click"), ({ box }) => moveTo(box))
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
   * the pointer goes `after` that, to let go there. Who gives up meanwhile doesn't wait for a page that takes long to complain.
   */
  const press = (button: keyof typeof pressed, count: number, after?: Aimed) => {
    const clicks = Array.map(Array.range(1, count), (clickCount) => ({
      down: mouse("mousePressed", { button, buttons: pressed[button], clickCount }),
      up: mouse("mouseReleased", { button, buttons: 0, clickCount })
    }))
    return after === undefined
      ? Effect.all(Array.flatMap(clicks, ({ down, up }) => [down, up]), { concurrency: 2 * count, discard: true })
      : Effect.forEach(
        clicks,
        ({ down, up }) =>
          Effect.andThen(down, follow(after)).pipe(Effect.onInterrupt(() => ending(up)), Effect.andThen(up)),
        { concurrency: 1, discard: true }
      )
  }
  const drag = Effect.fnUntraced(function*(from: Aimed, to: Aimed, reached: Effect.Effect<void, Reason>) {
    yield* Effect.addFinalizer(() => session.tell(Input.setInterceptDrags({ enabled: false })))
    const caught = yield* Effect.forkScoped(Stream.runHead(session.on(Input.dragIntercepted)), {
      startImmediately: true
    })
    /** Ends a drag of the browser's own, if the page began one. One that only follows the mouse ends with the button. */
    const end = Effect.fnUntraced(function*(types: ReadonlyArray<typeof drops[number] | "dragCancel">) {
      const dragged = yield* Effect.timeoutOption(Fiber.join(caught), "50 millis")
      if (Option.isNone(dragged) || Option.isNone(dragged.value)) return
      const { data } = dragged.value.value
      yield* Effect.forEach(types, (type) => session.input(Input.dispatchDragEvent({ type, ...pointer, data })), {
        concurrency: 1,
        discard: true
      })
    })
    const carry = Effect.gen(function*() {
      pointer = { x: pointer.x + 5, y: pointer.y + 5 }
      yield* mouse("mouseMoved", left)
      // What it is dragged to may go away once it is under way.
      const { box } = yield* place(to, "show").pipe(
        Effect.provideService(Patience, "1 second"),
        Effect.catchTag("NotUsable", () => Effect.fail(unusable(to.element, "hidden")))
      )
      yield* moveTo(box, left)
      yield* end(drops)
    })
    /** Out of the window there is nothing that it could be dropped on. */
    const takeOut = Effect.suspend(() => {
      pointer = { x: -1, y: -1 }
      return Effect.andThen(mouse("mouseMoved", left), end(["dragCancel"]))
    })
    const letGo = mouse("mouseReleased", { button: "left", buttons: 0, clickCount: 1 })
    yield* goTo(from, "drag", Effect.andThen(reached, session.send(Input.setInterceptDrags({ enabled: true }))))
    // The page takes no other input while something is dragged, so that has to end, whatever becomes of this.
    yield* Effect.andThen(mouse("mousePressed", { ...left, clickCount: 1 }), carry).pipe(
      Effect.onError(() => ending(Effect.andThen(Effect.ignore(takeOut), letGo))),
      Effect.andThen(letGo)
    )
  }, Effect.scoped)
  const scroll = Effect.fnUntraced(function*(by: Point, over: Aimed | undefined, reached: Effect.Effect<void, Reason>) {
    // The pointer may still be over a list or a map that scrolls by itself, from the act before.
    if (over === undefined) pointer = yield* document.ask("wheelAt")
    else {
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

  return { place, goTo, hover, press, drag, scroll }
}
