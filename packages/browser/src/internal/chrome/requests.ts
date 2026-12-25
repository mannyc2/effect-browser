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

/** No request goes there. */
const nowhere = { urlPattern: "nowhere:" }
/** A tab, frame or worker that closed meanwhile sends nothing any more. */
const isGone = (error: Cdp.Failure) =>
  error._tag === "SessionEnded" ? error.because !== "lost" : error.why === "No target with given id found"
const reach = /*#__PURE__*/ Effect.fnUntraced(function*(
  { targetId, type, url }: Protocol.Target.TargetInfo,
  isShared: boolean
) {
  // What is open in a Chrome that somebody else uses is theirs. Only a service worker may come to serve the program as well.
  if (isShared && type !== "service_worker") return
  if (type === "shared_worker") {
    const which = `the shared worker ${withoutSecrets(url)} was there before this program`
    const message = `${which}, and Chrome can't hold back what it sends. Close the tabs that use it, and connect again.`
    return yield* new CommandFailed({ method: "Fetch.enable", message })
  }
  if (type !== "page" && type !== "iframe" && type !== "service_worker") return
  const { send } = yield* here
  const again = Cdp.onTarget(targetId, Fetch.enable({ patterns: [] }))
  yield* send(Effect.catchIf(again, isGone, () => Effect.void))
})
/**
 * Has Chrome able to hold back what is open, now and later. It sees to that as it opens a page, a frame or a worker, and only
 * while there is something to hold back: whatever opens before that is out of reach. So it is asked from the start, for an
 * address where nobody goes. What was open even before that gets a new way to the network when it is asked on its own session.
 */
const reachAll = /*#__PURE__*/ Effect.fnUntraced(function*(isShared: boolean) {
  const { send } = yield* here
  // Chrome hears both before anything that the program does, so whatever is not among these is in reach.
  const asking = [send(Fetch.enable({ patterns: [nowhere] })), send(Target.getTargets())] as const
  const [, { targetInfos }] = yield* Effect.all(asking, { concurrency: 2 })
  yield* Effect.forEach(targetInfos, (info) => reach(info, isShared), { concurrency: 8, discard: true })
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

/** The page has given the request up, or the browser is gone, so nobody waits for an answer. */
const isGivenUp = (error: Cdp.Failure) => error._tag === "SessionEnded" || error.why === "Invalid InterceptionId."

/**
 * The rules of a running Chrome, on its own session. Where that isn't the program's alone, `isOwn` says which requests are. The
 * others go on as if there was no rule.
 */
export const make = /*#__PURE__*/ Effect.fnUntraced(
  function*(isOwn?: (event: Paused) => Effect.Effect<boolean, Cdp.Failure, Cdp.Session>) {
    const { send, tell } = yield* here
    const reached = yield* Effect.forkScoped(reachAll(isOwn !== undefined), { startImmediately: true })
    const rules = makeRules(
      (pattern) =>
        Fiber.join(reached).pipe(
          Effect.andThen(send(Fetch.enable({ patterns: [pattern] }))),
          Effect.mapError(couldnt("hold requests back"))
        ),
      // Chrome answers in turn. So when it answers this, it has heard before that the rule is over.
      (effect) => tell(Effect.andThen(Effect.exit(CdpBrowser.getVersion()), effect))
    )
    /** The requests that a rule said another site allows, while that site wasn't asked. */
    const allowed = new Set<string>()

    const refuse = ({ requestId, resourceType }: Paused) => {
      // "Aborted" leaves a page where it is. Any other reason takes it to an error page of Chrome's.
      const errorReason = resourceType === "Document" ? "Aborted" : "BlockedByClient"
      // Chrome refuses this only for a request that the page has given up.
      return Effect.ignore(Fetch.failRequest({ requestId, errorReason }))
    }
    const warn = ({ request }: Paused, why: string, ...cause: ReadonlyArray<Cause.Cause<unknown>>) =>
      Effect.logWarning(`Blocked ${request.method} ${withoutSecrets(request.url)}, as ${why}.`, ...cause)
    const fulfill = Effect.fnUntraced(function*(event: Paused, response: HttpServerResponse.HttpServerResponse) {
      // With the signal, a stream ends once nobody waits for it any more.
      const { body, web } = yield* Effect.promise((signal) => {
        const web = HttpServerResponse.toWeb(allowing(response, event), { signal })
        return web.arrayBuffer().then((body) => ({ body, web }))
      })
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
      if (isOwn && !(yield* isOwn(event))) return
      const answer = yield* rules.answerTo(event)
      // Chrome held it for a rule that is over by now.
      if (answer === undefined || answer === block) return yield* refuse(event)
      const wanted = wantedMethod(event)
      const key = keyOf(event)
      if (answer === pass) {
        if (Option.isSome(wanted)) allowed.delete(key)
        if (!allowed.has(key)) return
        yield* warn(event, "a rule let it go on that had answered in place of its site whether that allows it")
        return yield* refuse(event)
      }
      if (Option.isNone(wanted) || Headers.has(answer.headers, "access-control-allow-origin")) {
        allowed.delete(key)
        return yield* fulfill(event, answer)
      }
      allowed.add(key)
      return yield* fulfill(event, permission(event, wanted.value))
    })
    // The scope of an answer ends once the page has it, as its body may still be read from what is open there.
    // Where there is no answer in the end, the request is blocked, as it would go on to the network otherwise.
    yield* Cdp.answer(Fetch.requestPaused, (event) =>
      decide(event).pipe(
        Effect.catchIf(isGivenUp, () => Effect.void),
        Effect.catchCause((cause) => Effect.andThen(warn(event, "its answer can't be given", cause), refuse(event))),
        Effect.onInterrupt(() => tell(refuse(event)))
      ))
    return rules.add
  }
)
