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
  /** The answer that lets the page go on as if nobody had asked. */
  readonly usual: (params: unknown) => Reply
}

const question = <A>(
  method: string,
  id: (keyof A & string) | undefined,
  answers: ReadonlyArray<string>,
  usual: (params: A) => Reply,
  repeats = false
): Question => ({ method, id, repeats, answers, usual: (params) => usual(trusted<A>(params)) })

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
    ({ requestId }) => ({ method: "Fetch.continueRequest", params: { requestId } })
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
    })
  ),
  // This id is that of the screencast, which is two or three frames ahead.
  question<Protocol.Page.ScreencastFrameEvent>(
    "Page.screencastFrame",
    "sessionId",
    ["Page.screencastFrameAck"],
    ({ sessionId }) => ({ method: "Page.screencastFrameAck", params: { sessionId } }),
    true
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
    () => ({ method: "Debugger.resume", params: {} })
  ),
  question<Protocol.FedCm.DialogShownEvent>(
    "FedCm.dialogShown",
    "dialogId",
    ["FedCm.selectAccount", "FedCm.clickDialogButton", "FedCm.dismissDialog"],
    ({ dialogId }) => ({ method: "FedCm.dismissDialog", params: { dialogId } })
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
/** By a command that answers. */
export const answered: Readonly<Record<string, Question>> = /*#__PURE__*/ Record.fromEntries(
  /*#__PURE__*/ Array.flatMap(all, (question) => Array.map(question.answers, (answer) => [answer, question] as const))
)
