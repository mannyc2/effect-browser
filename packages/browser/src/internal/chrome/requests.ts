/** Answers the pages' requests in place of the network, for every tab, frame and worker, and every hop of a redirect. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Fetch from "@effect-browser/cdp/Fetch"
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Headers from "effect/http/Headers"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { block, make as makeRules, pass } from "../page/requests.ts"
import { here } from "./session.ts"

type Paused = Protocol.Fetch.RequestPausedEvent

/** An answer made up for another site's address has to allow the page to read it, as that site would. */
const allowing = (response: HttpServerResponse.HttpServerResponse, { request }: Paused) => {
  const origin = Headers.get(Headers.fromInput(request.headers), "origin")
  const own = Option.map(Result.getSuccess(Url.fromString(request.url)), (url) => url.origin)
  if (Headers.has(response.headers, "access-control-allow-origin")) return response
  return Option.match(Option.filter(origin, (origin) => !Option.contains(own, origin)), {
    onNone: () => response,
    onSome: (origin) =>
      HttpServerResponse.setHeaders(response, {
        "access-control-allow-origin": origin,
        "access-control-allow-credentials": "true"
      })
  })
}

/** A browser asks another site first whether it may. For a request that a rule answers, it always may. */
const permission = ({ request }: Paused): Option.Option<HttpServerResponse.HttpServerResponse> => {
  const headers = Headers.fromInput(request.headers)
  const method = Headers.get(headers, "access-control-request-method")
  if (request.method !== "OPTIONS") return Option.none()
  return Option.map(method, (method) =>
    HttpServerResponse.empty({
      headers: {
        "access-control-allow-methods": method,
        "access-control-allow-headers": Option.getOrElse(
          Headers.get(headers, "access-control-request-headers"),
          () => "*"
        )
      }
    }))
}

/** The rules of a running Chrome, on its own session. */
export const make = /*#__PURE__*/ Effect.gen(function*() {
  const { send } = yield* here
  const rules = makeRules((pattern) => Effect.ignore(send(Fetch.enable({ patterns: [pattern] }))))
  const fulfill = Effect.fnUntraced(function*(event: Paused, response: HttpServerResponse.HttpServerResponse) {
    const web = HttpServerResponse.toWeb(allowing(response, event))
    const body = yield* Effect.promise(() => web.arrayBuffer())
    return yield* Fetch.fulfillRequest({
      requestId: event.requestId,
      responseCode: web.status,
      responseHeaders: Array.map(Array.fromIterable(web.headers), ([name, value]) => ({ name, value })),
      body: Base64.encode(new Uint8Array(body))
    })
  })
  const decide = Effect.fnUntraced(function*(event: Paused) {
    const { request, requestId, resourceType } = event
    // Extensions that are built into Chrome load their files from this computer. No page asked for them.
    if (String.startsWith(request.url, "chrome-extension:") && resourceType !== "Document") return
    const answer = yield* Option.match(permission(event), {
      onNone: () => rules.answerTo(event),
      onSome: Effect.succeed
    })
    if (answer === pass) return
    if (answer !== block) return yield* fulfill(event, answer)
    // "Aborted" leaves a page where it is. Any other reason takes it to an error page of Chrome's.
    const errorReason = resourceType === "Document" ? "Aborted" : "BlockedByClient"
    return yield* Fetch.failRequest({ requestId, errorReason })
  })
  // The scope of an answer ends once the page has it, as its body may still be read from what is open there.
  // A request whose answer goes wrong is blocked, as it would go on to the network otherwise.
  yield* Cdp.answer(Fetch.requestPaused, (event) =>
    decide(event).pipe(
      Effect.catchCause(() => Fetch.failRequest({ requestId: event.requestId, errorReason: "Failed" })),
      Effect.ignore
    ))
  return rules.add
})
