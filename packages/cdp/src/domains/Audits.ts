/**
 * Audits domain allows investigation of page violations and possible improvements.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Returns the response body and size if it were re-encoded with the specified settings. Only
 * applies to images.
 */
export const getEncodedResponse = /*#__PURE__*/ command<
  [params: Protocol.Audits.GetEncodedResponseRequest],
  Protocol.Audits.GetEncodedResponseResponse
>("Audits.getEncodedResponse")

/** Disables issues domain, prevents further issues from being reported to the client. */
export const disable = /*#__PURE__*/ command<[], void>("Audits.disable", true)

/**
 * Enables issues domain, sends the issues collected so far to the client by means of the
 * `issueAdded` event.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("Audits.enable", { method: "Audits.disable", params: {} }, true)

/**
 * Runs the form issues check for the target page. Found issues are reported
 * using Audits.issueAdded event.
 */
export const checkFormsIssues = /*#__PURE__*/ command<[], Protocol.Audits.CheckFormsIssuesResponse>(
  "Audits.checkFormsIssues"
)

export const issueAdded = /*#__PURE__*/ event<"Audits.issueAdded", Protocol.Audits.IssueAddedEvent>("Audits.issueAdded")
