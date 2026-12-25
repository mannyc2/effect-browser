/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Enables the |SmartCardEmulation| domain.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("SmartCardEmulation.enable", {
  method: "SmartCardEmulation.disable",
  params: {}
}, true)

/** Disables the |SmartCardEmulation| domain. */
export const disable = /*#__PURE__*/ command<[], void>("SmartCardEmulation.disable", true)

/**
 * Reports the successful result of a |SCardEstablishContext| call.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gaa1b8970169fd4883a6dc4a8f43f19b67
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardestablishcontext
 */
export const reportEstablishContextResult = /*#__PURE__*/ command<
  [params: Protocol.SmartCardEmulation.ReportEstablishContextResultRequest],
  void
>("SmartCardEmulation.reportEstablishContextResult", true)

/**
 * Reports the successful result of a |SCardReleaseContext| call.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga6aabcba7744c5c9419fdd6404f73a934
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardreleasecontext
 */
export const reportReleaseContextResult = /*#__PURE__*/ command<
  [params: Protocol.SmartCardEmulation.ReportReleaseContextResultRequest],
  void
>("SmartCardEmulation.reportReleaseContextResult", true)

/**
 * Reports the successful result of a |SCardListReaders| call.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga93b07815789b3cf2629d439ecf20f0d9
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardlistreadersa
 */
export const reportListReadersResult = /*#__PURE__*/ command<
  [params: Protocol.SmartCardEmulation.ReportListReadersResultRequest],
  void
>("SmartCardEmulation.reportListReadersResult", true)

/**
 * Reports the successful result of a |SCardGetStatusChange| call.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga33247d5d1257d59e55647c3bb717db24
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardgetstatuschangea
 */
export const reportGetStatusChangeResult = /*#__PURE__*/ command<
  [params: Protocol.SmartCardEmulation.ReportGetStatusChangeResultRequest],
  void
>("SmartCardEmulation.reportGetStatusChangeResult", true)

/**
 * Reports the result of a |SCardBeginTransaction| call.
 * On success, this creates a new transaction object.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gaddb835dce01a0da1d6ca02d33ee7d861
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardbegintransaction
 */
export const reportBeginTransactionResult = /*#__PURE__*/ command<
  [params: Protocol.SmartCardEmulation.ReportBeginTransactionResultRequest],
  void
>("SmartCardEmulation.reportBeginTransactionResult", true)

/**
 * Reports the successful result of a call that returns only a result code.
 * Used for: |SCardCancel|, |SCardDisconnect|, |SCardSetAttrib|, |SCardEndTransaction|.
 *
 * This maps to:
 * 1. SCardCancel
 *    PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gaacbbc0c6d6c0cbbeb4f4debf6fbeeee6
 *    Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardcancel
 *
 * 2. SCardDisconnect
 *    PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga4be198045c73ec0deb79e66c0ca1738a
 *    Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scarddisconnect
 *
 * 3. SCardSetAttrib
 *    PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga060f0038a4ddfd5dd2b8fadf3c3a2e4f
 *    Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardsetattrib
 *
 * 4. SCardEndTransaction
 *    PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gae8742473b404363e5c587f570d7e2f3b
 *    Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardendtransaction
 */
export const reportPlainResult = /*#__PURE__*/ command<
  [params: Protocol.SmartCardEmulation.ReportPlainResultRequest],
  void
>("SmartCardEmulation.reportPlainResult", true)

/**
 * Reports the successful result of a |SCardConnect| call.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga4e515829752e0a8dbc4d630696a8d6a5
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardconnecta
 */
export const reportConnectResult = /*#__PURE__*/ command<
  [params: Protocol.SmartCardEmulation.ReportConnectResultRequest],
  void
>("SmartCardEmulation.reportConnectResult", true)

/**
 * Reports the successful result of a call that sends back data on success.
 * Used for |SCardTransmit|, |SCardControl|, and |SCardGetAttrib|.
 *
 * This maps to:
 * 1. SCardTransmit
 *    PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga9a2d77242a271310269065e64633ab99
 *    Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardtransmit
 *
 * 2. SCardControl
 *    PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gac3454d4657110fd7f753b2d3d8f4e32f
 *    Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardcontrol
 *
 * 3. SCardGetAttrib
 *    PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gaacfec51917255b7a25b94c5104961602
 *    Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardgetattrib
 */
export const reportDataResult = /*#__PURE__*/ command<
  [params: Protocol.SmartCardEmulation.ReportDataResultRequest],
  void
>("SmartCardEmulation.reportDataResult", true)

/**
 * Reports the successful result of a |SCardStatus| call.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gae49c3c894ad7ac12a5b896bde70d0382
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardstatusa
 */
export const reportStatusResult = /*#__PURE__*/ command<
  [params: Protocol.SmartCardEmulation.ReportStatusResultRequest],
  void
>("SmartCardEmulation.reportStatusResult", true)

/** Reports an error result for the given request. */
export const reportError = /*#__PURE__*/ command<[params: Protocol.SmartCardEmulation.ReportErrorRequest], void>(
  "SmartCardEmulation.reportError",
  true
)

/**
 * Fired when |SCardEstablishContext| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gaa1b8970169fd4883a6dc4a8f43f19b67
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardestablishcontext
 */
export const establishContextRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.establishContextRequested",
  Protocol.SmartCardEmulation.EstablishContextRequestedEvent
>("SmartCardEmulation.establishContextRequested")

/**
 * Fired when |SCardReleaseContext| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga6aabcba7744c5c9419fdd6404f73a934
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardreleasecontext
 */
export const releaseContextRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.releaseContextRequested",
  Protocol.SmartCardEmulation.ReleaseContextRequestedEvent
>("SmartCardEmulation.releaseContextRequested")

/**
 * Fired when |SCardListReaders| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga93b07815789b3cf2629d439ecf20f0d9
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardlistreadersa
 */
export const listReadersRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.listReadersRequested",
  Protocol.SmartCardEmulation.ListReadersRequestedEvent
>("SmartCardEmulation.listReadersRequested")

/**
 * Fired when |SCardGetStatusChange| is called. Timeout is specified in milliseconds.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga33247d5d1257d59e55647c3bb717db24
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardgetstatuschangea
 */
export const getStatusChangeRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.getStatusChangeRequested",
  Protocol.SmartCardEmulation.GetStatusChangeRequestedEvent
>("SmartCardEmulation.getStatusChangeRequested")

/**
 * Fired when |SCardCancel| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gaacbbc0c6d6c0cbbeb4f4debf6fbeeee6
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardcancel
 */
export const cancelRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.cancelRequested",
  Protocol.SmartCardEmulation.CancelRequestedEvent
>("SmartCardEmulation.cancelRequested")

/**
 * Fired when |SCardConnect| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga4e515829752e0a8dbc4d630696a8d6a5
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardconnecta
 */
export const connectRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.connectRequested",
  Protocol.SmartCardEmulation.ConnectRequestedEvent
>("SmartCardEmulation.connectRequested")

/**
 * Fired when |SCardDisconnect| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga4be198045c73ec0deb79e66c0ca1738a
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scarddisconnect
 */
export const disconnectRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.disconnectRequested",
  Protocol.SmartCardEmulation.DisconnectRequestedEvent
>("SmartCardEmulation.disconnectRequested")

/**
 * Fired when |SCardTransmit| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga9a2d77242a271310269065e64633ab99
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardtransmit
 */
export const transmitRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.transmitRequested",
  Protocol.SmartCardEmulation.TransmitRequestedEvent
>("SmartCardEmulation.transmitRequested")

/**
 * Fired when |SCardControl| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gac3454d4657110fd7f753b2d3d8f4e32f
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardcontrol
 */
export const controlRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.controlRequested",
  Protocol.SmartCardEmulation.ControlRequestedEvent
>("SmartCardEmulation.controlRequested")

/**
 * Fired when |SCardGetAttrib| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gaacfec51917255b7a25b94c5104961602
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardgetattrib
 */
export const getAttribRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.getAttribRequested",
  Protocol.SmartCardEmulation.GetAttribRequestedEvent
>("SmartCardEmulation.getAttribRequested")

/**
 * Fired when |SCardSetAttrib| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#ga060f0038a4ddfd5dd2b8fadf3c3a2e4f
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardsetattrib
 */
export const setAttribRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.setAttribRequested",
  Protocol.SmartCardEmulation.SetAttribRequestedEvent
>("SmartCardEmulation.setAttribRequested")

/**
 * Fired when |SCardStatus| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gae49c3c894ad7ac12a5b896bde70d0382
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardstatusa
 */
export const statusRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.statusRequested",
  Protocol.SmartCardEmulation.StatusRequestedEvent
>("SmartCardEmulation.statusRequested")

/**
 * Fired when |SCardBeginTransaction| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gaddb835dce01a0da1d6ca02d33ee7d861
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardbegintransaction
 */
export const beginTransactionRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.beginTransactionRequested",
  Protocol.SmartCardEmulation.BeginTransactionRequestedEvent
>("SmartCardEmulation.beginTransactionRequested")

/**
 * Fired when |SCardEndTransaction| is called.
 *
 * This maps to:
 * PC/SC Lite: https://pcsclite.apdu.fr/api/group__API.html#gae8742473b404363e5c587f570d7e2f3b
 * Microsoft: https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardendtransaction
 */
export const endTransactionRequested = /*#__PURE__*/ event<
  "SmartCardEmulation.endTransactionRequested",
  Protocol.SmartCardEmulation.EndTransactionRequestedEvent
>("SmartCardEmulation.endTransactionRequested")
