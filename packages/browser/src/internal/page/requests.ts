/** Rules that answer a page's requests in place of the network. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Headers from "effect/http/Headers"
import * as HttpBody from "effect/http/HttpBody"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as UrlParams from "effect/http/UrlParams"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import type { PageError } from "../../PageError.ts"
import { normal } from "./addresses.ts"
import type { Browser, RequestPattern } from "./pageTypes.ts"

/** The two answers that aren't responses of their own. */
export const pass = /*#__PURE__*/ HttpServerResponse.empty()
export const block = /*#__PURE__*/ HttpServerResponse.empty()

/** As much of a request as the rules look at. */
export interface Asked extends Pick<Protocol.Fetch.RequestPausedEvent, "resourceType"> {
  readonly request: Pick<Protocol.Network.Request, "url" | "method" | "headers" | "hasPostData" | "postDataEntries">
}
type Pattern = Pick<Protocol.Fetch.RequestPattern, "urlPattern" | "resourceType">
type OnRequest = Browser["Service"]["onRequest"]
type Response = HttpServerResponse.HttpServerResponse
interface Rule {
  readonly pattern: Pattern
  readonly fits: (asked: Asked) => boolean
  /** Gives nothing once the rule is over. */
  answer: (request: HttpServerRequest.HttpServerRequest) => Effect.Effect<Response | undefined, never, Scope.Scope>
}

const literally = /[.*+?^${}()|[\]\\]/g
/** What an address has to look like for one of Chrome's patterns: `*` is any text, `?` a letter or none, and `\` escapes. */
const toRegExp = (urlPattern: string): RegExp => {
  const parts = Array.map(
    Array.fromIterable(String.matchAll(urlPattern, /\\(.)|([*?])|([^\\*?]+)/g)),
    ([, escaped, wild, text]) => {
      if (wild !== undefined) return wild === "*" ? ".*" : ".?"
      return String.replace(escaped ?? text ?? "", literally, "\\$&")
    }
  )
  return new RegExp(`^${Array.join(parts, "")}$`, "s")
}
/** Chrome loads these three in one way, and holds each of them back for a pattern of any. It tells of them all as the first. */
const kindOf = (type: Pattern["resourceType"]) => type === "Fetch" || type === "EventSource" ? "XHR" : type
/** An address as a request has it, such as `https://a.example/`. None begins with `/`: that is a path at any site. */
const asAsked = (address: string): string => {
  if (String.startsWith(address, "/")) return `*${address}`
  return String.includes(address, "*") ? address : normal(address)
}
const toRule = (which: RequestPattern, answer: Rule["answer"]): Rule => {
  const pattern = Predicate.isString(which) ? { urlPattern: String.replace(asAsked(which), /[?\\]/g, "\\$&") } : which
  const { resourceType, urlPattern = "*" } = pattern
  const url = toRegExp(urlPattern)
  return {
    pattern,
    answer,
    fits: (asked) =>
      url.test(asked.request.url) && (resourceType === undefined || kindOf(resourceType) === kindOf(asked.resourceType))
  }
}

/** What is in a file that was picked, Chrome keeps to itself. */
class NotTold extends Schema.TaggedError<NotTold, { readonly brand: unique symbol }>(
  "effect-browser/internal/page/requests/NotTold"
)("NotTold", {}) {
  override get message(): string {
    return "Chrome doesn't tell all of what this request sends, such as what is in a picked file."
  }
}
const bytesOf = /*#__PURE__*/ Effect.fnUntraced(function*({ bytes }: Protocol.Network.PostDataEntry) {
  if (bytes === undefined) return yield* new NotTold({})
  return yield* Effect.fromResult(Base64.decode(bytes))
})
/**
 * What a rule is asked about. Its body fails where Chrome doesn't tell all of it, so that nobody takes a part for the whole. It
 * is made without a `Request`, which Node refuses for an address with a user and a password in it.
 */
const toServerRequest = ({ request }: Asked) => {
  const { hasPostData = false, headers, method, postDataEntries, url } = request
  const parts: ReadonlyArray<Protocol.Network.PostDataEntry> = postDataEntries ?? (hasPostData ? [{}] : [])
  const body = HttpBody.stream(Stream.mapEffect(Stream.fromIterable(parts), bytesOf))
  return HttpServerRequest.fromClientRequest(
    HttpClientRequest.makeWith(method, url, UrlParams.empty, Option.none(), Headers.fromInput(headers), body)
  ).modify({ url })
}

/** The rules in place, and what they make of a request. */
export interface Rules {
  readonly add: OnRequest
  /** A response, `pass` or `block`. Nothing if no rule is about the request, or if one was over before it could say. */
  readonly answerTo: (asked: Asked) => Effect.Effect<Response | undefined, never, Scope.Scope>
}
/**
 * `asks` has a browser ask about the requests of a pattern, until the scope closes. The browser may have asked about some more
 * by the time it hears of that, so `afterwards` runs an effect once it has.
 */
export const make = (
  asks: (pattern: Pattern) => Effect.Effect<void, PageError, Scope.Scope>,
  afterwards: (effect: Effect.Effect<void>) => Effect.Effect<void>
): Rules => {
  const rules = new Set<Rule>()
  const over = (rule: Rule) =>
    Effect.suspend(() => {
      rule.answer = () => Effect.undefined
      return afterwards(Effect.sync(() => rules.delete(rule)))
    })
  return {
    add: Effect.fnUntraced(function*(which, answer) {
      const rule = toRule(which, answer)
      yield* Effect.acquireRelease(Effect.sync(() => rules.add(rule)), () => over(rule))
      yield* asks(rule.pattern)
    }),
    answerTo: Effect.fnUntraced(function*(asked) {
      const about = Array.filter(Array.reverse(rules), ({ fits }) => fits(asked))
      let all = Array.isReadonlyArrayEmpty(about) ? undefined : pass
      for (const rule of about) {
        const given = yield* rule.answer(toServerRequest(asked))
        if (given === undefined) all = undefined
        else if (given !== pass) return given
      }
      return all
    })
  }
}
