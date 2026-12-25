/** Answers the pages' requests in place of the network, for every tab, frame and worker, and every hop of a redirect. */
import * as CdpBrowser from "@effect-browser/cdp/Browser"
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Fetch from "@effect-browser/cdp/Fetch"
import * as Target from "@effect-browser/cdp/Target"
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import type * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Fiber from "effect/Fiber"
import * as Headers from "effect/http/Headers"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { CommandFailed } from "../../PageError.ts"
import { withoutSecrets } from "../page/addresses.ts"
import { couldnt } from "../page/couldnt.ts"
import { block, make as makeRules, pass } from "../page/requests.ts"
import { here } from "./session.ts"

type Paused = Protocol.Fetch.RequestPausedEvent

// What is open already

/** A request that the page has given up, or whose browser is gone, waits for no answer. */
const isGivenUp = (error: Cdp.Failure) => error._tag === "SessionEnded" || error.why === "Invalid InterceptionId."
/** No request goes there. */
const nowhere = { urlPattern: "nowhere:" }
/** A tab, frame or worker that closed before its turn sends nothing any more. */
const isGone = (error: Cdp.Failure) =>
  error._tag === "SessionEnded" ? error.because !== "lost" : error.why === "No target with given id found"
/**
 * Has Chrome able to hold back whatever is open, now and later. Chrome decides that for a page, a frame or a worker as it opens:
 * what opens while nothing is to be held back is out of reach from then on. So it is asked from the start, for an address that
 * nobody goes to. What was open before gets another way to the network when it is asked on a session of its own.
 */
const reachAll = /*#__PURE__*/ Effect.gen(function*() {
  const { send } = yield* here
  // Together, so that what the program opens is not among those that were there before.
  const [, { targetInfos }] = yield* Effect.all(
    [send(Fetch.enable({ patterns: [nowhere] })), send(Target.getTargets())],
    { concurrency: 2 }
  )
  yield* Effect.forEach(targetInfos, ({ targetId, type, url }) => {
    if (type === "page" || type === "iframe" || type === "service_worker") {
      const again = Cdp.onTarget(targetId, Fetch.enable({ patterns: [] }))
      return send(Effect.catchIf(again, isGone, () => Effect.void))
    }
    if (type !== "shared_worker") return Effect.void
    const why = `the shared worker ${withoutSecrets(url)} was there first, and Chrome can't hold back what that sends. ` +
      "Close the tabs that use it before you connect."
    return Effect.fail(new CommandFailed({ method: "Fetch.enable", message: why }))
  }, { concurrency: 8, discard: true })
})

// Between two sites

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

/** The question whether another site allows a request, which a browser asks it first, has the method of that request. */
const wantedMethod = ({ request }: Paused): Option.Option<string> =>
  request.method === "OPTIONS"
    ? Headers.get(Headers.fromInput(request.headers), "access-control-request-method")
    : Option.none()
/** The same for the question and for the request that it is about. */
const keyOf = (event: Paused) => {
  const { headers, method, url } = event.request
  const origin = Option.getOrElse(Headers.get(Headers.fromInput(headers), "origin"), () => "")
  return `${origin} ${Option.getOrElse(wantedMethod(event), () => method)} ${url}`
}
/** The other site's yes, for this one time, as the next request may go there. */
const permission = ({ request }: Paused, method: string) =>
  HttpServerResponse.empty({
    headers: {
      "access-control-allow-methods": method,
      "access-control-allow-headers": Option.getOrElse(
        Headers.get(Headers.fromInput(request.headers), "access-control-request-headers"),
        () => "*"
      ),
      "access-control-max-age": "0"
    }
  })

// The rules

/** The rules of a running Chrome, on its own session. */
export const make = /*#__PURE__*/ Effect.gen(function*() {
  const { send, tell } = yield* here
  const reached = yield* Effect.forkScoped(reachAll, { startImmediately: true })
  const rules = makeRules(
    (pattern) =>
      Fiber.join(reached).pipe(
        Effect.andThen(send(Fetch.enable({ patterns: [pattern] }))),
        Effect.mapError(couldnt("hold requests back"))
      ),
    // Chrome answers in turn. So when it answers this, it has heard before that the rule is over.
    (effect) => tell(Effect.andThen(Effect.exit(CdpBrowser.getVersion()), effect))
  )
  /** The requests that a rule said another site allows, where that site wasn't asked. */
  const allowed = new Set<string>()

  /** Chrome takes this unless the page has given the request up. */
  const refuse = ({ requestId, resourceType }: Paused) => {
    // "Aborted" leaves a page where it is. Any other reason takes it to an error page of Chrome's.
    const errorReason = resourceType === "Document" ? "Aborted" : "BlockedByClient"
    return Effect.ignore(Fetch.failRequest({ requestId, errorReason }))
  }
  const refuseAs = (why: string, event: Paused, ...cause: ReadonlyArray<Cause.Cause<unknown>>) => {
    const { method, url } = event.request
    return Effect.andThen(Effect.logWarning(`Blocked ${method} ${withoutSecrets(url)}, as ${why}.`, ...cause), refuse(event))
  }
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
    const { request, resourceType } = event
    // Extensions that are built into Chrome load their files from this computer. No page asked for them.
    if (String.startsWith(request.url, "chrome-extension:") && resourceType !== "Document") return
    const answer = yield* rules.answerTo(event)
    // Chrome held it for a rule that is over by now.
    if (answer === undefined || answer === block) return yield* refuse(event)
    const wanted = wantedMethod(event)
    const key = keyOf(event)
    if (Option.isSome(wanted)) {
      allowed.delete(key)
      if (answer === pass) return
      if (Headers.has(answer.headers, "access-control-allow-origin")) return yield* fulfill(event, answer)
      allowed.add(key)
      return yield* fulfill(event, permission(event, wanted.value))
    }
    if (answer !== pass) {
      allowed.delete(key)
      return yield* fulfill(event, answer)
    }
    if (allowed.has(key)) return yield* refuseAs("a rule answered whether its site allows it, and then let it go on", event)
  })
  // The scope of an answer ends once the page has it, as its body may still be read from what is open there.
  // Where there is no answer in the end, the request is blocked, as it would go on to the network otherwise.
  yield* Cdp.answer(Fetch.requestPaused, (event) =>
    decide(event).pipe(
      Effect.catchIf(isGivenUp, () => Effect.void),
      Effect.catchCause((cause) => refuseAs("its answer can't be given", event, cause)),
      Effect.onInterrupt(() => tell(refuse(event)))
    ))
  return rules.add
})
