/** What Chrome says happens in a tab, told as the events of its page. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { PageGone } from "../../PageError.ts"
import { type Dialog, Id, PageEvent } from "../page/pageTypes.ts"
import type { Tell } from "../page/performing.ts"
import type { Session } from "./cdp.ts"

const { cases } = PageEvent

/** Follows a tab, and answers its dialogs. */
export const follow = /*#__PURE__*/ Effect.fnUntraced(
  function*(
    session: Session,
    targetId: string,
    tell: Tell,
    answer: (dialog: Dialog) => Effect.Effect<boolean | string>
  ) {
    const scope = yield* Effect.scope
    const navigated = (frame: string, url: string, sameDocument: boolean) =>
      frame === targetId ? tell((on) => cases.Navigated.make({ ...on, url, sameDocument })) : Effect.void

    yield* session.listen(
      "Page.frameNavigated",
      ({ frame }) => navigated(frame.id, `${frame.url}${frame.urlFragment ?? ""}`, false)
    )
    yield* session.listen("Page.navigatedWithinDocument", ({ frameId, url }) => navigated(frameId, url, true))
    yield* session.listen("Page.loadEventFired", () => tell((on) => cases.Loaded.make(on)))
    yield* session.listen(
      "Runtime.exceptionThrown",
      ({ exceptionDetails: { exception, text } }) =>
        tell((on) => cases.ScriptFailed.make({ ...on, message: exception?.description ?? text }))
    )
    yield* session.listen("Runtime.consoleAPICalled", ({ args, type }) => {
      const said = Array.map(args, ({ description, value }) => globalThis.String(value ?? description))
      return type === "error"
        ? tell((on) => cases.ScriptFailed.make({ ...on, message: Array.join(said, " ") }))
        : Effect.void
    })
    yield* session.listen(
      "Network.requestWillBeSent",
      ({ request: { method, url }, requestId, type = "Other" }) =>
        tell((on) => cases.Requested.make({ ...on, request: requestId, method, url, kind: type }))
    )
    yield* session.listen(
      "Network.responseReceived",
      ({ requestId, response: { status } }) => tell((on) => cases.Responded.make({ ...on, request: requestId, status }))
    )
    yield* session.listen(
      "Network.loadingFailed",
      ({ errorText, requestId }) =>
        tell((on) => cases.RequestFailed.make({ ...on, request: requestId, why: errorText }))
    )
    yield* session.listen("Inspector.targetCrashed", () =>
      Effect.andThen(
        tell((on) => cases.Closed.make({ ...on, because: "crashed" })),
        session.end(new PageGone({ because: "crashed" }))
      ))
    yield* session.listen("Page.javascriptDialogOpening", ({ message, type }) =>
      Effect.gen(function*() {
        const given = yield* answer({ kind: type, message, page: Id.make(targetId) })
        yield* tell((on) => cases.DialogAnswered.make({ ...on, kind: type, message, answer: globalThis.String(given) }))
        yield* session.send("Page.handleJavaScriptDialog", {
          accept: given !== false,
          ...(typeof given === "string" && { promptText: given })
        })
      }).pipe(Effect.ignore, Effect.forkIn(scope)))
  }
)
