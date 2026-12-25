/** Does acts in a tab with a mouse and a keyboard, as a person does. */
import * as Input from "@effect-browser/cdp/Input"
import * as Page from "@effect-browser/cdp/Page"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { NotFound, NotLoaded, type Reason } from "../../PageError.ts"
import { Typing } from "../../Presentation.ts"
import { Act } from "../page/actTypes.ts"
import { withoutSecrets } from "../page/addresses.ts"
import * as Keys from "../page/keys.ts"
import type { Element } from "../page/outlineTypes.ts"
import type { Tab } from "../page/pageTypes.ts"
import type { Doing, Tell } from "../page/performing.ts"
import { quoted } from "../page/text.ts"
import { Held } from "../page/turns.ts"
import type { Document } from "./document.ts"
import * as Mouse from "./mouse.ts"
import type { Failure, Session } from "./session.ts"

const isLoad = /*#__PURE__*/ Act.isAnyOf(["Goto", "Back", "Reload"])
/** Acts that are nothing unless the page gets what is pressed. A field to fill gets the cursor without that. */
const isPress = /*#__PURE__*/ Act.isAnyOf(["Click", "Drag", "Type", "Press"])

export const make = (
  session: Session,
  document: Document,
  tell: Tell,
  page: () => Tab
): Doing["carryOut"] => {
  const { drag, goTo, place, press, scroll } = Mouse.make(session, document, tell, page)

  // The keyboard

  const hold = (keys: ReadonlyArray<string>, held: ReadonlyArray<string>) =>
    Keys.hold((event) => session.input(Input.dispatchKeyEvent(event)), keys, held)
  const chord = Effect.fnUntraced(function*(keys: string | Redacted.Redacted, reached: Effect.Effect<void, Reason>) {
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
          : session.input(Input.insertText({ text: piece }))
      )
    )
  })
  const open = (text: string | Redacted.Redacted) => Redacted.isRedacted(text) ? Redacted.value(text) : text
  /** Where no field has the cursor, the page may still listen for the keys, as a game does. */
  const type = Effect.fnUntraced(
    function*(element: Element, text: string | Redacted.Redacted, reached: Effect.Effect<void, Reason>) {
      const unfit = yield* document.ask("unfit", element.ref, "fill")
      const isField = unfit === undefined
      const presses = !isField && /[ \n]/.test(open(text))
      if (unfit === "disabled" || presses && (yield* document.ask("unfit", element.ref, "type")) !== undefined) {
        return yield* Mouse.unusable(element, unfit ?? "wrong kind")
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
    function*(field: Mouse.Aimed, written: string | Redacted.Redacted, reached: Effect.Effect<void, Reason>) {
      const isSecret = Redacted.isRedacted(written)
      const text = open(written)
      const { ref } = field.element
      yield* goTo(field, "fill")
      yield* press("left", 1, reached)
      if (field.at !== undefined) {
        yield* session.input(Input.dispatchKeyEvent({ type: "rawKeyDown", commands: ["selectAll"] }))
      } else if ((yield* document.ask("focus", ref, isSecret)) === "value") {
        return yield* document.ask("set", ref, text)
      }
      yield* text === "" ? document.ask("clear") : write(text, isSecret)
    }
  )

  // The rest

  const goto = Effect.fnUntraced(function*(url: string, reached: Effect.Effect<void, Reason>) {
    yield* document.freed
    const { errorText = "" } = yield* session.send(Page.navigate({ url })).pipe(
      Effect.catchTag("CommandFailed", ({ message }) => Effect.succeed({ errorText: message })),
      // Without an answer from Chrome, the server may have got the request all the same.
      Effect.tapError(() => reached),
      // The tab would go there still, and until then Chrome asks the page that shows nothing.
      Effect.onInterrupt(() => session.tell(Page.stopLoading()))
    )
    if (errorText !== "") return yield* new NotLoaded({ url: withoutSecrets(url), why: errorText })
    yield* reached
  })
  /** Leaves the page for another one that Chrome knows. The page may ask whether to, and a rule for dialogs refuse. */
  const leave = Effect.fnUntraced(function*(url: string, go: Effect.Effect<void, Failure>) {
    yield* document.freed
    if (yield* document.left(go)) return
    return yield* new NotLoaded({ url: withoutSecrets(url), why: "net::ERR_ABORTED" })
  })
  const back = Effect.fnUntraced(function*(reached: Effect.Effect<void, Reason>) {
    const { currentIndex, entries } = yield* session.send(Page.getNavigationHistory())
    const before = entries[currentIndex - 1]
    if (before === undefined) return yield* new NotLoaded({ url: "the page before this one", why: "there is none" })
    yield* reached
    yield* leave(before.url, session.send(Page.navigateToHistoryEntry({ entryId: before.id })))
  })
  const select = Effect.fnUntraced(
    function*(field: Mouse.Aimed, options: ReadonlyArray<string>, reached: Effect.Effect<void, Reason>) {
      yield* place(field, "select")
      yield* reached
      const labels = yield* document.ask("choose", field.element.ref, options)
      if (labels === undefined) return
      const target = `the option ${Array.join(Array.map(options, quoted), ", ")}`
      return yield* new NotFound({ target, closest: Array.take(labels, 10) })
    }
  )

  return Effect.fnUntraced(function*(act, points, reached): Effect.fn.Return<void, Reason> {
    const aimed = (element: Element): Mouse.Aimed => ({ element, at: points.on })
    yield* Act.match(act, {
      Goto: ({ to }) => goto(to, reached),
      Back: () => back(reached),
      Reload: ({ url }) => Effect.andThen(reached, leave(url, session.send(Page.reload()))),
      Click: ({ button, count, element }) =>
        Effect.flatMap(
          goTo(aimed(element)),
          (leaves) => press(button, count, reached, leaves ? aimed(element) : undefined)
        ),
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
    if (arrival === "lost") return yield* Mouse.swallowed(act.element)
    if (arrival === "strayed") return yield* Mouse.unusable(act.element, "moving")
    if (arrival === "cut" && act._tag === "Click") return yield* Mouse.unusable(act.element, "replaced")
  })
}
