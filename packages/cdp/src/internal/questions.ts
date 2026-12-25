/** What Chrome waits for: which event asks, which commands answer it, and what is sent where nobody else answers. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import { trusted } from "./trusted.ts"

/** A command to send, on the session that the question came from unless it names another. */
export interface Reply {
  readonly method: string
  readonly params: object
  readonly sessionId?: string
}
export interface Question {
  readonly method: string
  /** The parameter that names one question among several, in the event and in its answer. Without it there is one at a time. */
  readonly id: string | undefined
  /** Several at a time may have the same id, and each wants an answer. */
  readonly repeats: boolean
  readonly answers: ReadonlyArray<string>
  /** The event that says that it needs no answer any more, whoever gave one. */
  readonly over: string | undefined
  /** The answer that lets the page go on as if nobody had asked, and what is left where Chrome refuses that. */
  readonly usual: ReadonlyArray<(params: unknown) => Reply>
}

const question = <A>(
  method: string,
  id: (keyof A & string) | undefined,
  answers: ReadonlyArray<string>,
  usual: (params: A) => Reply,
  { over, repeats = false, orElse }: {
    readonly over?: string
    readonly repeats?: boolean
    readonly orElse?: (params: A) => Reply
  } = {}
): Question => ({
  method,
  id,
  repeats,
  answers,
  over,
  usual: Array.map(orElse === undefined ? [usual] : [usual, orElse], (reply) => (params) => reply(trusted<A>(params)))
})

export const letGo = "Runtime.runIfWaitingForDebugger"
/** The question that every new target asks: may it run its first line? */
export const newTarget: Question = /*#__PURE__*/ question<Protocol.Target.AttachedToTargetEvent>(
  "Target.attachedToTarget",
  "sessionId",
  [],
  ({ sessionId }) => ({ method: letGo, params: {}, sessionId })
)
const all = [
  newTarget,
  question<Protocol.Fetch.RequestPausedEvent>(
    "Fetch.requestPaused",
    "requestId",
    ["Fetch.continueRequest", "Fetch.continueResponse", "Fetch.failRequest", "Fetch.fulfillRequest"],
    ({ requestId }) => ({ method: "Fetch.continueRequest", params: { requestId } }),
    // A request can't go on once its body was taken as a stream.
    { orElse: ({ requestId }) => ({ method: "Fetch.failRequest", params: { requestId, errorReason: "Failed" } }) }
  ),
  // "Default" would ask the person in front of a Chrome with windows, who may not be there.
  question<Protocol.Fetch.AuthRequiredEvent>(
    "Fetch.authRequired",
    "requestId",
    ["Fetch.continueWithAuth"],
    ({ requestId }) => ({
      method: "Fetch.continueWithAuth",
      params: { requestId, authChallengeResponse: { response: "CancelAuth" } }
    })
  ),
  question<Protocol.Page.JavascriptDialogOpeningEvent>(
    "Page.javascriptDialogOpening",
    undefined,
    ["Page.handleJavaScriptDialog"],
    ({ type }) => ({
      method: "Page.handleJavaScriptDialog",
      params: { accept: type === "alert" || type === "beforeunload" }
    }),
    { over: "Page.javascriptDialogClosed" }
  ),
  // This id is that of the screencast, which is two or three frames ahead.
  question<Protocol.Page.ScreencastFrameEvent>(
    "Page.screencastFrame",
    "sessionId",
    ["Page.screencastFrameAck"],
    ({ sessionId }) => ({ method: "Page.screencastFrameAck", params: { sessionId } }),
    { repeats: true }
  ),
  question<Protocol.Debugger.PausedEvent>(
    "Debugger.paused",
    undefined,
    [
      "Debugger.resume",
      "Debugger.stepInto",
      "Debugger.stepOut",
      "Debugger.stepOver",
      "Debugger.continueToLocation",
      "Debugger.restartFrame"
    ],
    () => ({ method: "Debugger.resume", params: {} }),
    { over: "Debugger.resumed" }
  ),
  question<Protocol.FedCm.DialogShownEvent>(
    "FedCm.dialogShown",
    "dialogId",
    ["FedCm.selectAccount", "FedCm.clickDialogButton", "FedCm.dismissDialog"],
    ({ dialogId }) => ({ method: "FedCm.dismissDialog", params: { dialogId } }),
    { over: "FedCm.dialogClosed" }
  ),
  question<Protocol.DeviceAccess.DeviceRequestPromptedEvent>(
    "DeviceAccess.deviceRequestPrompted",
    "id",
    ["DeviceAccess.selectPrompt", "DeviceAccess.cancelPrompt"],
    ({ id }) => ({ method: "DeviceAccess.cancelPrompt", params: { id } })
  )
]

/** By the event that asks. */
export const questions: Readonly<Record<string, Question>> = /*#__PURE__*/ Record.fromIterableBy(
  all,
  ({ method }) => method
)
/** By the event that says that it is over. */
export const overs: Readonly<Record<string, Question>> = /*#__PURE__*/ Record.fromEntries(
  /*#__PURE__*/ Array.flatMap(
    all,
    (question) => question.over === undefined ? [] : [[question.over, question] as const]
  )
)
/** By a command that answers. */
export const answered: Readonly<Record<string, Question>> = /*#__PURE__*/ Record.fromEntries(
  /*#__PURE__*/ Array.flatMap(all, (question) => Array.map(question.answers, (answer) => [answer, question] as const))
)
