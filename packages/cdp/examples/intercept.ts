/** Blocks some requests of a page, answers others, and lets the rest go on. */
import { Cdp, Fetch } from "@effect-browser/cdp"
import { Effect } from "effect"
import { Base64 } from "effect/encoding"

export const intercept = (blocked: RegExp, answers: Record<string, string>) =>
  Effect.gen(function*() {
    yield* Cdp.answer(Fetch.requestPaused, ({ request, requestId }) => {
      const { pathname } = new URL(request.url)
      if (blocked.test(request.url)) return Fetch.failRequest({ requestId, errorReason: "BlockedByClient" })
      const answer = answers[pathname]
      if (answer === undefined) return Effect.void
      return Fetch.fulfillRequest({
        requestId,
        responseCode: 200,
        responseHeaders: [{ name: "content-type", value: "application/json" }],
        body: Base64.encode(answer)
      })
    })
    yield* Fetch.enable({ patterns: [{ urlPattern: "*" }] })
  })
