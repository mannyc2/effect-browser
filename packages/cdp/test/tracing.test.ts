/** Promise 9: every command is a span. */
import { Cdp, Page, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Tracer from "effect/Tracer"
import { attaching } from "./targets.ts"

it.effect("a command is a span with its method, session and target, and with how it ended", () =>
  Effect.gen(function*() {
    const spans: Array.NonEmptyArray<Tracer.Span> | Array<Tracer.Span> = []
    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options)
        spans.push(span)
        return span
      }
    })
    yield* Effect.gen(function*() {
      yield* Page.enable()
      yield* Cdp.onTarget("tab", Effect.ignore(Page.navigate({ url: "" })))
    }).pipe(Effect.scoped, Effect.provideService(Tracer.Tracer, tracer))
    assert.deepStrictEqual(
      Array.map(spans, ({ attributes, kind, name, status }) => [
        name,
        kind,
        attributes.get("cdp.session"),
        attributes.get("cdp.target"),
        status._tag === "Ended" && Exit.isSuccess(status.exit)
      ]),
      [
        ["Page.enable", "client", undefined, undefined, true],
        ["Target.attachToTarget", "client", undefined, undefined, true],
        ["Page.navigate", "client", "on tab", "tab", false]
      ]
    )
  }).pipe(Effect.provide(TestCdp.layer([attaching]))))
