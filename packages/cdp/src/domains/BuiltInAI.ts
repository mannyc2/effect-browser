/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import { command, keptOn } from "../internal/definitions.ts"

/**
 * Enables the BuiltInAI domain.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>(
  "BuiltInAI.enable",
  { method: "BuiltInAI.disable", params: {} },
  true
)

/** Disables the BuiltInAI domain. */
export const disable = /*#__PURE__*/ command<[], void>("BuiltInAI.disable", true)
