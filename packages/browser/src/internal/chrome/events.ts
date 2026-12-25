/** What Chrome says happens in a tab, told as the events of its page. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Network from "@effect-browser/cdp/Network"
import * as Page from "@effect-browser/cdp/Page"
import * as Runtime from "@effect-browser/cdp/Runtime"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import { type Dialog, Id, PageEvent } from "../page/pageTypes.ts"
import type { Tell } from "../page/performing.ts"

const { cases } = PageEvent

/** What a dialog gets. A person may see it too, where the browser itself can show it in a window. */
export type Answer = (dialog: Dialog, isShown: boolean) => Effect.Effect<boolean | string>

/** Follows a tab, and answers its dialogs. */
export const follow = /*#__PURE__*/ Effect.fnUntraced(
  function*(
    targetId: string,
    tell: Tell,
    answer: Answer
  ) {
    const navigated = (frame: string, url: string, sameDocument: boolean) =>
      frame === targetId ? tell((on) => cases.Navigated.make({ ...on, url, sameDocument })) : Effect.void

    yield* Cdp.listen(
      Page.frameNavigated,
      ({ frame }) => navigated(frame.id, `${frame.url}${frame.urlFragment ?? ""}`, false)
    )
    yield* Cdp.listen(Page.navigatedWithinDocument, ({ frameId, url }) => navigated(frameId, url, true))
    yield* Cdp.listen(Page.loadEventFired, () => tell((on) => cases.Loaded.make(on)))
    yield* Cdp.listen(
      Runtime.exceptionThrown,
      ({ exceptionDetails: { exception, text } }) =>
        tell((on) => cases.ScriptFailed.make({ ...on, message: exception?.description ?? text }))
    )
    yield* Cdp.listen(Runtime.consoleAPICalled, ({ args, type }) => {
      const said = Array.map(args, ({ description, value }) => globalThis.String(value ?? description))
      return type === "error"
        ? tell((on) => cases.ScriptFailed.make({ ...on, message: Array.join(said, " ") }))
        : Effect.void
    })
    const responded = (request: string, status: number) =>
      tell((on) => cases.Responded.make({ ...on, request, status }))
    yield* Cdp.listen(
      Network.requestWillBeSent,
      ({ redirectResponse, request: { method, url }, requestId, type = "Other" }) =>
        // Chrome says what answered one hop of a redirect only as it goes on to the next.
        Effect.andThen(
          redirectResponse === undefined ? Effect.void : responded(requestId, redirectResponse.status),
          tell((on) => cases.Requested.make({ ...on, request: requestId, method, url, kind: type }))
        )
    )
    yield* Cdp.listen(
      Network.responseReceived,
      ({ requestId, response: { status } }) => responded(requestId, status)
    )
    yield* Cdp.listen(
      Network.loadingFailed,
      ({ errorText, requestId }) =>
        tell((on) => cases.RequestFailed.make({ ...on, request: requestId, why: errorText }))
    )
    yield* Cdp.answer(
      Page.javascriptDialogOpening,
      ({ defaultPrompt, hasBrowserHandler, message, type }) =>
        Effect.gen(function*() {
          // A person or another program may answer first. What comes after that would go to the next dialog.
          const closed = yield* Cdp.subscribe(Page.javascriptDialogClosed)
          const given = yield* Effect.raceFirst(
            Effect.asSome(answer({ kind: type, message, page: Id.make(targetId) }, hasBrowserHandler)),
            Effect.as(Queue.take(closed), Option.none())
          )
          if (Option.isNone(given)) return
          const { value } = given
          // OK keeps the text that a prompt came with, as it does for a person.
          const text = value === true && type === "prompt" ? defaultPrompt : value
          yield* Page.handleJavaScriptDialog({
            accept: value !== false,
            ...(typeof text === "string" && { promptText: text })
          })
          yield* tell((on) =>
            cases.DialogAnswered.make({ ...on, kind: type, message, answer: globalThis.String(value) })
          )
        }).pipe(Effect.ignore)
    )
  }
)
