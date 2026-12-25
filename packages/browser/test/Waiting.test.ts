/** What a new tab is told before it runs, held against Chrome's own description of its protocol. */
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { createRequire } from "node:module"
import { answersNothing } from "../src/internal/chrome/waiting.ts"

const Answer = Schema.Struct({ optional: Schema.optional(Schema.Boolean) })
const Command = Schema.Struct({ name: Schema.String, returns: Schema.optional(Schema.Array(Answer)) })
const Domain = Schema.Struct({ domain: Schema.String, commands: Schema.Array(Command) })
const decode = Schema.decodeUnknownEffect(Schema.Struct({ domains: Schema.Array(Domain) }))
const require = createRequire(import.meta.url)

it.effect("only commands that Chrome answers with nothing are sent without waiting", () =>
  Effect.gen(function*() {
    const parts = yield* Effect.forEach(
      ["browser", "js"],
      (part) => decode(require(`devtools-protocol/json/${part}_protocol.json`)),
      { concurrency: 1 }
    )
    const domains = Array.flatMap(parts, ({ domains }) => domains)
    const commands = Array.flatMap(domains, ({ commands, domain }) =>
      Array.map(commands, ({ name, returns = [] }) => ({ method: `${domain}.${name}`, returns })))
    const told = Array.filter(commands, ({ method }) =>
      answersNothing.test(method))
    assert.isAbove(told.length, 30)
    assert.deepStrictEqual(
      Array.filter(told, ({ returns }) =>
        Array.some(returns, ({ optional }) => !optional)),
      []
    )
    const needed = [
      "Emulation.setDeviceMetricsOverride",
      "Emulation.setTimezoneOverride",
      "Emulation.setUserAgentOverride",
      "Network.setExtraHTTPHeaders",
      "Page.setBypassCSP"
    ]
    for (const method of needed) assert.match(method, answersNothing)
  }))
