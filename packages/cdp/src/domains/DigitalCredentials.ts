/**
 * This domain allows interacting with the Digital Credentials API for automation.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/**
 * Sets the behavior of the virtual wallet for digital credential requests
 * issued from this frame.
 */
export const setVirtualWalletBehavior = /*#__PURE__*/ command<
  [params: Protocol.DigitalCredentials.SetVirtualWalletBehaviorRequest],
  void
>("DigitalCredentials.setVirtualWalletBehavior", true)
