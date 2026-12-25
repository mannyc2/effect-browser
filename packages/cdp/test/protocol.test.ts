/** Promise 6: the whole protocol, as Chrome wrote it down, and what comes after it. */
import * as Everything from "@effect-browser/cdp"
import { Cdp, Fetch, Page, Runtime, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import browser from "devtools-protocol/json/browser_protocol.json" with { type: "json" }
import js from "devtools-protocol/json/js_protocol.json" with { type: "json" }
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"

interface Domain {
  readonly domain: string
  readonly commands?: ReadonlyArray<{ readonly name: string }>
  readonly events?: ReadonlyArray<{ readonly name: string }>
}
it("has every command and event of both protocol files", () => {
  const domains: ReadonlyArray<Domain> = [...browser.domains, ...js.domains]
  const names = Array.flatMap(
    domains,
    ({ commands = [], domain, events = [] }) => Array.map([...commands, ...events], ({ name }) => `${domain}.${name}`)
  )
  const here = Array.flatMap(
    Record.toEntries<string, object>(Everything),
    ([domain, all]) =>
      domain === "Cdp" || domain === "TestCdp" ?
        [] :
        Array.flatMap(
          Record.toEntries<string, unknown>({ ...all }),
          ([name, it]) => Predicate.hasProperty(it, "method") && it.method === `${domain}.${name}` ? [it.method] : []
        )
  )
  assert.sameMembers(here, names)
  assert.isAbove(here.length, 900)
})
it.effect("takes what a newer Chrome sends that this protocol doesn't know", () =>
  Effect.gen(function*() {
    const dialogs = yield* Cdp.subscribe(Cdp.anyOf(Page.javascriptDialogOpening))
    const newer = Cdp.event<"Page.newer", { readonly also: number }>("Page.newer")
    const events = yield* Cdp.subscribe(newer)
    yield* TestCdp.emit(newer, { also: 1 })
    const command = Cdp.command<[params: { readonly by: number }], { readonly sum: number }>("Page.addNewer")
    assert.deepStrictEqual(yield* command({ by: 2 }), { sum: 3 })
    assert.deepStrictEqual(yield* Queue.take(events), { also: 1 })
    assert.strictEqual(yield* Queue.size(dialogs), 0)
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      TestCdp.reply(
        Cdp.command<[params: { readonly by: number }], { readonly sum: number }>("Page.addNewer"),
        ({ by }) => Effect.succeed({ sum: by + 1 })
      )
    ]))
  ))

/** What the types refuse. Nobody runs it. */
export const refused = Effect.gen(function*() {
  // @ts-expect-error: a URL is needed
  yield* Page.navigate({})
  // @ts-expect-error: no such parameter
  yield* Runtime.evaluate({ expression: "", expresion: "" })
  // @ts-expect-error: Chrome waits on it, so it is to be answered
  yield* Cdp.subscribe(Fetch.requestPaused)
  // @ts-expect-error: Chrome doesn't wait on it
  yield* Cdp.answer(Page.loadEventFired, () => Effect.void)
})
