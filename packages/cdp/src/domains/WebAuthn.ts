/**
 * This domain allows configuring virtual authenticators to test the WebAuthn
 * API.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Enable the WebAuthn domain and start intercepting credential storage and
 * retrieval with a virtual authenticator.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[params?: Protocol.WebAuthn.EnableRequest], void>("WebAuthn.enable", {
  method: "WebAuthn.disable",
  params: {}
}, true)

/** Disable the WebAuthn domain. */
export const disable = /*#__PURE__*/ command<[], void>("WebAuthn.disable", true)

/** Creates and adds a virtual authenticator. */
export const addVirtualAuthenticator = /*#__PURE__*/ command<
  [params: Protocol.WebAuthn.AddVirtualAuthenticatorRequest],
  Protocol.WebAuthn.AddVirtualAuthenticatorResponse
>("WebAuthn.addVirtualAuthenticator")

/** Resets parameters isBogusSignature, isBadUV, isBadUP to false if they are not present. */
export const setResponseOverrideBits = /*#__PURE__*/ command<
  [params: Protocol.WebAuthn.SetResponseOverrideBitsRequest],
  void
>("WebAuthn.setResponseOverrideBits", true)

/** Removes the given authenticator. */
export const removeVirtualAuthenticator = /*#__PURE__*/ command<
  [params: Protocol.WebAuthn.RemoveVirtualAuthenticatorRequest],
  void
>("WebAuthn.removeVirtualAuthenticator", true)

/** Adds the credential to the specified authenticator. */
export const addCredential = /*#__PURE__*/ command<[params: Protocol.WebAuthn.AddCredentialRequest], void>(
  "WebAuthn.addCredential",
  true
)

/**
 * Returns a single credential stored in the given virtual authenticator that
 * matches the credential ID.
 */
export const getCredential = /*#__PURE__*/ command<
  [params: Protocol.WebAuthn.GetCredentialRequest],
  Protocol.WebAuthn.GetCredentialResponse
>("WebAuthn.getCredential")

/** Returns all the credentials stored in the given virtual authenticator. */
export const getCredentials = /*#__PURE__*/ command<
  [params: Protocol.WebAuthn.GetCredentialsRequest],
  Protocol.WebAuthn.GetCredentialsResponse
>("WebAuthn.getCredentials")

/** Removes a credential from the authenticator. */
export const removeCredential = /*#__PURE__*/ command<[params: Protocol.WebAuthn.RemoveCredentialRequest], void>(
  "WebAuthn.removeCredential",
  true
)

/** Clears all the credentials from the specified device. */
export const clearCredentials = /*#__PURE__*/ command<[params: Protocol.WebAuthn.ClearCredentialsRequest], void>(
  "WebAuthn.clearCredentials",
  true
)

/**
 * Sets whether User Verification succeeds or fails for an authenticator.
 * The default is true.
 */
export const setUserVerified = /*#__PURE__*/ command<[params: Protocol.WebAuthn.SetUserVerifiedRequest], void>(
  "WebAuthn.setUserVerified",
  true
)

/**
 * Sets whether tests of user presence will succeed immediately (if true) or fail to resolve (if false) for an authenticator.
 * The default is true.
 */
export const setAutomaticPresenceSimulation = /*#__PURE__*/ command<
  [params: Protocol.WebAuthn.SetAutomaticPresenceSimulationRequest],
  void
>("WebAuthn.setAutomaticPresenceSimulation", true)

/**
 * Allows setting credential properties.
 * https://w3c.github.io/webauthn/#sctn-automation-set-credential-properties
 */
export const setCredentialProperties = /*#__PURE__*/ command<
  [params: Protocol.WebAuthn.SetCredentialPropertiesRequest],
  void
>("WebAuthn.setCredentialProperties", true)

/** Triggered when a credential is added to an authenticator. */
export const credentialAdded = /*#__PURE__*/ event<"WebAuthn.credentialAdded", Protocol.WebAuthn.CredentialAddedEvent>(
  "WebAuthn.credentialAdded"
)

/**
 * Triggered when a credential is deleted, e.g. through
 * PublicKeyCredential.signalUnknownCredential().
 */
export const credentialDeleted = /*#__PURE__*/ event<
  "WebAuthn.credentialDeleted",
  Protocol.WebAuthn.CredentialDeletedEvent
>("WebAuthn.credentialDeleted")

/**
 * Triggered when a credential is updated, e.g. through
 * PublicKeyCredential.signalCurrentUserDetails().
 */
export const credentialUpdated = /*#__PURE__*/ event<
  "WebAuthn.credentialUpdated",
  Protocol.WebAuthn.CredentialUpdatedEvent
>("WebAuthn.credentialUpdated")

/** Triggered when a credential is used in a webauthn assertion. */
export const credentialAsserted = /*#__PURE__*/ event<
  "WebAuthn.credentialAsserted",
  Protocol.WebAuthn.CredentialAssertedEvent
>("WebAuthn.credentialAsserted")
