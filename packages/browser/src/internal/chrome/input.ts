/** Does acts in a tab with a mouse and a keyboard, as a person does. */
import * as Input from "@effect-browser/cdp/Input"
import * as Page from "@effect-browser/cdp/Page"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { Patience } from "../../Page.ts"
import { NotFound, NotLoaded, type Reason } from "../../PageError.ts"
import { Typing } from "../../Presentation.ts"
import { Act } from "../page/actTypes.ts"
import { withoutSecrets } from "../page/addresses.ts"
import * as Keys from "../page/keys.ts"
import type { Element } from "../page/outlineTypes.ts"
import type { Tab } from "../page/pageTypes.ts"
import { type Doing, readable, type Tell } from "../page/performing.ts"
import { quoted } from "../page/text.ts"
import { Held } from "../page/turns.ts"
import type { Document } from "./document.ts"
import * as Mouse from "./mouse.ts"
import type { Failure, Session } from "./session.ts"

const isLoad = /*#__PURE__*/ Act.isAnyOf(["Goto", "Back", "Reload"])
/** Acts that are nothing unless the page gets what is pressed. A field to fill gets the cursor without that. */
const isPress = /*#__PURE__*/ Act.isAnyOf(["Click", "Drag", "Type", "Press"])
/** What Chrome says where the tab stays as it is. The server may have got the request, and done what that asks for. */
const aborted = "net::ERR_ABORTED"
const refused = `${aborted}, as where a rule blocks it, the page refuses to be left, or the answer has no page`
/** What Chrome says where it hasn't asked the server. After all else, such as a line that broke, the server may have done it. */
const isUnsent = (errorText: string) =>
  !/^net::/.test(errorText) || /^net::ERR_(NAME|ADDRESS|CERT|PROXY|TUNNEL|SOCKS|FILE)_/.test(errorText) ||
  /^net::ERR_(INTERNET_DISCONNECTED|CONNECTION_(REFUSED|FAILED|TIMED_OUT)|UNSAFE_PORT)$/.test(errorText) ||
  /^net::ERR_(INVALID_URL|(DISALLOWED|UNKNOWN)_URL_SCHEME|BLOCKED_BY_(CLIENT|ADMINISTRATOR))$/.test(errorText)
const isWriting = /*#__PURE__*/ Act.isAnyOf(["Fill", "Type"])

/** For how many letters at most keys are pressed. A longer text is put in a field at once, as each key takes the page time. */
const mostKeys = 100
const isKey = (letter: string) => /^[ -~]$/.test(letter)
/**
 * What a text is typed in: the letters of an American keyboard, one by one, and what lies between them. In a field a line
 * break is no key, as Enter sends a form.
 */
const strokesOf = (text: string, isField: boolean): ReadonlyArray<string> => {
  if (!isField) return Array.fromIterable(text)
  const strokes = Array.filter(String.split(text, /(?<=[ -~])|(?=[ -~])/), String.isNonEmpty)
  return strokes.length > mostKeys ? [text] : strokes
}

/** What a text is written to, and what is said where the page has taken that away after the first letter. */
interface Paper {
  readonly element: Element
  readonly isField: boolean
  readonly gone: "moving" | "replaced"
  /** Fails once the tab shows another page. */
  readonly isHere: Effect.Effect<void, Reason>
}

export const make = (
  session: Session,
  document: Document,
  tell: Tell,
  page: () => Tab
): Doing["carryOut"] => {
  const { drag, goTo, hover, place, press, scroll } = Mouse.make(session, document, tell, page)

  // The keyboard

  const hold = (keys: ReadonlyArray<string>, held: ReadonlyArray<string>) =>
    Keys.hold((event) => session.input(Input.dispatchKeyEvent(event)), keys, held)
  const chord = Effect.fnUntraced(function*(keys: string, reached: Effect.Effect<void, Reason>) {
    const all = yield* Keys.chord(keys)
    yield* reached
    yield* hold(all, yield* Held)(Effect.void)
  })
  const open = (text: string | Redacted.Redacted) => Redacted.isRedacted(text) ? Redacted.value(text) : text
  const strikeKey = Keys.strike((event) => session.input(Input.dispatchKeyEvent(event)))
  /** Types where the cursor is. The text goes to its field and those that this one passes the cursor to, or nowhere. */
  const write = Effect.fnUntraced(
    function*(written: string | Redacted.Redacted, { element, gone, isField, isHere }: Paper) {
      const text = open(written)
      const strike = (stroke: string) =>
        isField && !isKey(stroke)
          ? session.input(Input.insertText({ text: stroke }))
          : strikeKey(stroke === "\n" ? "Enter" : stroke)
      // Chrome keeps the order of what it is sent, so no letter waits for the answer to the one before.
      const strikeAll = (strokes: ReadonlyArray<string>) =>
        Effect.forEach(strokes, strike, { concurrency: mostKeys, discard: true })
      /** Where a letter moves the cursor, the page has to have done so before the next. The first shows whether it does. */
      const strikeWhole = Effect.fnUntraced(function*(strokes: ReadonlyArray<string>) {
        let left = strokes
        while (Array.isReadonlyArrayNonEmpty(left)) {
          const [stroke, ...others] = left
          yield* strike(stroke)
          left = others
          if (Array.isReadonlyArrayEmpty(left)) return
          const goes = yield* document.ask("rest", Array.join(left, "").length)
          yield* isHere
          if (goes === "gone") return yield* Mouse.unusable(element, gone)
          if (goes === "stays") return yield* strikeAll(left)
        }
      })
      const typing = yield* Typing
      // The pieces of a secret come as bullets, so what is typed is counted off from the text itself.
      const letters = Array.fromIterable(text)
      yield* typing(Redacted.isRedacted(written) ? String.repeat("•", letters.length) : text).pipe(
        Stream.mapAccum(() => 0, (from, piece) => {
          const to = from + Array.fromIterable(piece).length
          return [to, [Array.join(letters.slice(from, to), "")]]
        }),
        Stream.tap(() => isHere),
        // Pieces come at a pace of their own, which an answer that is still on its way doesn't hold up.
        Stream.mapEffect((piece) => (piece === text ? strikeWhole : strikeAll)(strokesOf(piece, isField)), {
          concurrency: mostKeys
        }),
        Stream.runDrain
      )
    }
  )
  const onThisPage = (element: Element) =>
    Effect.map(
      document.stays,
      (stays) => Effect.flatMap(stays, (isSo) => isSo ? Effect.void : Effect.fail(Mouse.unusable(element, "replaced")))
    )
  /** Where no field has the cursor, the page may still listen for the keys, as a game does. */
  const type = Effect.fnUntraced(
    function*(element: Element, text: string | Redacted.Redacted, reached: Effect.Effect<void, Reason>) {
      const isHere = yield* onThisPage(element)
      const unfit = yield* document.ask("unfit", element.ref, "fill")
      const isField = unfit === undefined
      const presses = !isField && /[ \n]/.test(open(text))
      if (unfit === "disabled" || presses && (yield* document.ask("unfit", element.ref, "type")) !== undefined) {
        return yield* Mouse.unusable(element, unfit ?? "wrong kind")
      }
      yield* reached
      if (Redacted.isRedacted(text) && !(yield* document.ask("conceal"))) return yield* readable
      yield* write(text, { element, isField, gone: "replaced", isHere })
    }
  )
  const fill = Effect.fnUntraced(
    function*(field: Mouse.Aimed, written: string | Redacted.Redacted, reached: Effect.Effect<void, Reason>) {
      const { at, element } = field
      const text = open(written)
      const isHere = yield* onThisPage(element)
      yield* goTo(field, "fill", reached)
      yield* press("left", 1)
      const got = yield* document.ask("focus", element.ref, Redacted.isRedacted(written))
      if (got === "readable") return yield* readable
      if (got === "gone" || got === "other" && at === undefined) return yield* Mouse.unusable(element, "moving")
      if (got === "value") return yield* document.ask("set", element.ref, text)
      // What is at a point may hold a field that our script can't reach, as a frame of another site does.
      if (got === "other") yield* session.input(Input.dispatchKeyEvent({ type: "rawKeyDown", commands: ["selectAll"] }))
      if (text === "") return yield* document.ask("clear")
      yield* write(written, { element, isField: true, gone: "moving", isHere })
    }
  )

  // The rest

  const goto = Effect.fnUntraced(function*(url: string, reached: Effect.Effect<void, Reason>) {
    yield* document.freed
    const before = document.redirects()
    const { errorText = "", isDownload = false } = yield* session.send(Page.navigate({ url })).pipe(
      Effect.catchTag("CommandFailed", ({ message }) => Effect.succeed({ errorText: message, isDownload: false })),
      // Without an answer from Chrome, the server may have got the request all the same.
      Effect.tapError(() => reached),
      // The tab would go there still, and until then Chrome asks the page that shows nothing.
      Effect.onInterrupt(() => session.tell(Page.stopLoading()))
    )
    if (!isUnsent(errorText) || errorText === "" || document.redirects() > before) yield* reached
    if (errorText === "") return
    const why = errorText === aborted ? refused : errorText
    return yield* new NotLoaded({ url: withoutSecrets(url), why: isDownload ? "it is a file to download" : why })
  })
  /** Leaves the page for another one that Chrome knows. The page may ask whether to, and a rule for dialogs refuse. */
  const leave = Effect.fnUntraced(function*(url: string, go: Effect.Effect<void, Failure>) {
    yield* document.freed
    if (yield* document.left(go)) return
    return yield* new NotLoaded({ url: withoutSecrets(url), why: refused })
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
      // It may have gone while a guard took its time.
      yield* Effect.provideService(place(field, "select"), Patience, 0)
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
          goTo(aimed(element), "click", reached),
          (leaves) => press(button, count, leaves ? aimed(element) : undefined)
        ),
      Hover: ({ element }) => Effect.andThen(reached, hover(aimed(element))),
      Drag: ({ element, to }) => drag(aimed(element), { element: to, at: points.to }, reached),
      Fill: ({ element, text }) => fill(aimed(element), text, reached),
      Type: ({ element, text }) => type(element, text, reached),
      Press: ({ keys }) => chord(keys, reached),
      Scroll: ({ by, over }) => scroll(by, over && aimed(over), reached),
      Select: ({ element, options }) => select(aimed(element), options, reached)
    })
    if (isLoad(act)) return
    const arrival = yield* document.shown
    if (isWriting(act)) {
      if (open(act.text) === "") return
      if (arrival === "erased") return yield* Mouse.unusable(act.element, "replaced")
    }
    if (!isPress(act)) return
    if (arrival === "lost") return yield* Mouse.swallowed(act.element)
    if (arrival === "strayed") return yield* Mouse.unusable(act.element, "moving")
    if (arrival === "cut" && act._tag === "Click") return yield* Mouse.unusable(act.element, "replaced")
  })
}
