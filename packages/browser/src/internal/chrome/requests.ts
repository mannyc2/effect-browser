/** Answers the pages' requests in place of the network, for every tab, frame and worker, and every hop of a redirect. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Headers from "effect/http/Headers"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import type { Browser } from "../page/pageTypes.ts"
import { block, make as makeRules, pass } from "../page/requests.ts"
import type { Failure, Session } from "./cdp.ts"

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

/** The rules of a running Chrome. */
export const make: (browser: Session) => Effect.Effect<Browser["Service"]["onRequest"], never, Scope.Scope> =
  /*#__PURE__*/ Effect.fnUntraced(function*(browser: Session) {
    const scope = yield* Effect.scope
    // Without rules nothing matches. `Fetch.disable` would lose a request that is about to be told of: it never goes on.
    const rules = makeRules((patterns) => Effect.ignore(browser.send("Fetch.enable", { patterns: [...patterns] })))
    const fulfill = Effect.fnUntraced(function*(event: Paused, response: HttpServerResponse.HttpServerResponse) {
      const web = HttpServerResponse.toWeb(allowing(response, event))
      const body = yield* Effect.promise(() => web.arrayBuffer())
      return yield* browser.send("Fetch.fulfillRequest", {
        requestId: event.requestId,
        responseCode: web.status,
        responseHeaders: Array.map(Array.fromIterable(web.headers), ([name, value]) => ({ name, value })),
        body: Base64.encode(new Uint8Array(body))
      })
    })
    const decide = Effect.fnUntraced(function*(event: Paused): Effect.fn.Return<unknown, Failure, Scope.Scope> {
      const { requestId, resourceType } = event
      const answer = yield* Option.match(permission(event), {
        onNone: () => rules.answerTo(event),
        onSome: Effect.succeed
      })
      if (answer === pass) return yield* browser.send("Fetch.continueRequest", { requestId })
      if (answer !== block) return yield* fulfill(event, answer)
      // "Aborted" leaves a page where it is. Any other reason takes it to an error page of Chrome's.
      const errorReason = resourceType === "Document" ? "Aborted" : "BlockedByClient"
      return yield* browser.send("Fetch.failRequest", { requestId, errorReason })
    })
    // The scope of an answer ends once the page has it, as its body may still be read from what is open there.
    const answer = (event: Paused) => Effect.ignore(Effect.scoped(decide(event)))
    yield* browser.listen("Fetch.requestPaused", (event) => Effect.forkIn(answer(event), scope))
    return rules.add
  })
