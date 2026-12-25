/** Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it. */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** Disables tracking security state changes. */
export const disable = /*#__PURE__*/ command<[], void>("Security.disable", true)

/**
 * Enables tracking security state changes.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>(
  "Security.enable",
  { method: "Security.disable", params: {} },
  true
)

/** Enable/disable whether all certificate errors should be ignored. */
export const setIgnoreCertificateErrors = /*#__PURE__*/ command<
  [params: Protocol.Security.SetIgnoreCertificateErrorsRequest],
  void
>("Security.setIgnoreCertificateErrors", true)

/**
 * Handles a certificate error that fired a certificateError event.
 * @deprecated
 */
export const handleCertificateError = /*#__PURE__*/ command<
  [params: Protocol.Security.HandleCertificateErrorRequest],
  void
>("Security.handleCertificateError", true)

/**
 * Enable/disable overriding certificate errors. If enabled, all certificate error events need to
 * be handled by the DevTools client and should be answered with `handleCertificateError` commands.
 * @deprecated
 */
export const setOverrideCertificateErrors = /*#__PURE__*/ command<
  [params: Protocol.Security.SetOverrideCertificateErrorsRequest],
  void
>("Security.setOverrideCertificateErrors", true)

/**
 * There is a certificate error. If overriding certificate errors is enabled, then it should be
 * handled with the `handleCertificateError` command. Note: this event does not fire if the
 * certificate error has been allowed internally. Only one client per target should override
 * certificate errors at the same time.
 * @deprecated
 */
export const certificateError = /*#__PURE__*/ event<
  "Security.certificateError",
  Protocol.Security.CertificateErrorEvent
>("Security.certificateError")

/**
 * The security state of the page changed.
 * @experimental
 */
export const visibleSecurityStateChanged = /*#__PURE__*/ event<
  "Security.visibleSecurityStateChanged",
  Protocol.Security.VisibleSecurityStateChangedEvent
>("Security.visibleSecurityStateChanged")

/**
 * The security state of the page changed. No longer being sent.
 * @deprecated
 */
export const securityStateChanged = /*#__PURE__*/ event<
  "Security.securityStateChanged",
  Protocol.Security.SecurityStateChangedEvent
>("Security.securityStateChanged")
