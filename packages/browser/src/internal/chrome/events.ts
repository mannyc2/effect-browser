/** What Chrome says happens in a tab, told as the events of its page. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Network from "@effect-browser/cdp/Network"
import * as Page from "@effect-browser/cdp/Page"
import * as Runtime from "@effect-browser/cdp/Runtime"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { type Dialog, Id, PageEvent } from "../page/pageTypes.ts"
import type { Tell } from "../page/performing.ts"

const { cases } = PageEvent

/** Follows a tab, and answers its dialogs. */
export const follow = /*#__PURE__*/ Effect.fnUntraced(
  function*(
    targetId: string,
    tell: Tell,
    answer: (dialog: Dialog) => Effect.Effect<boolean | string>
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
    yield* Cdp.listen(
      Network.requestWillBeSent,
      ({ request: { method, url }, requestId, type = "Other" }) =>
        tell((on) => cases.Requested.make({ ...on, request: requestId, method, url, kind: type }))
    )
    yield* Cdp.listen(
      Network.responseReceived,
      ({ requestId, response: { status } }) => tell((on) => cases.Responded.make({ ...on, request: requestId, status }))
    )
    yield* Cdp.listen(
      Network.loadingFailed,
      ({ errorText, requestId }) =>
        tell((on) => cases.RequestFailed.make({ ...on, request: requestId, why: errorText }))
    )
    yield* Cdp.answer(Page.javascriptDialogOpening, ({ defaultPrompt, message, type }) =>
      Effect.gen(function*() {
        const given = yield* answer({ kind: type, message, page: Id.make(targetId) })
        yield* tell((on) => cases.DialogAnswered.make({ ...on, kind: type, message, answer: globalThis.String(given) }))
        // OK gives the text that the prompt proposes, which Chrome doesn't do by itself.
        const text = given === true ? defaultPrompt : given
        yield* Page.handleJavaScriptDialog({
          accept: given !== false,
          ...(typeof text === "string" && { promptText: text })
        })
      }).pipe(Effect.ignore))
  }
)
