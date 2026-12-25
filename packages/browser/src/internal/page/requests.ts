/** Rules that answer a page's requests in place of the network. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import type { Browser, RequestPattern } from "./pageTypes.ts"

/** The two answers that aren't responses of their own. */
export const pass = /*#__PURE__*/ HttpServerResponse.empty()
export const block = /*#__PURE__*/ HttpServerResponse.empty()

/** As much of a request as the rules look at. */
export interface Asked extends Pick<Protocol.Fetch.RequestPausedEvent, "resourceType"> {
  readonly request: Pick<Protocol.Network.Request, "url" | "method" | "headers" | "postDataEntries">
}
type Pattern = Pick<Protocol.Fetch.RequestPattern, "urlPattern" | "resourceType">
type OnRequest = Browser["Service"]["onRequest"]
interface Rule {
  readonly pattern: Pattern
  readonly fits: (asked: Asked) => boolean
  readonly answer: Parameters<OnRequest>[1]
}

const literally = /[.*+?^${}()|[\]\\]/g
/** What an address has to look like for one of Chrome's patterns, where `*` is any text, `?` any letter, and `\` escapes. */
const toRegExp = (urlPattern: string): RegExp => {
  const parts = Array.map(
    Array.fromIterable(String.matchAll(urlPattern, /\\(.)|([*?])|([^\\*?]+)/g)),
    ([, escaped, wild, text]) => {
      if (wild !== undefined) return wild === "*" ? ".*" : "."
      return String.replace(escaped ?? text ?? "", literally, "\\$&")
    }
  )
  return new RegExp(`^${Array.join(parts, "")}$`, "s")
}
const toRule = (which: RequestPattern, answer: Rule["answer"]): Rule => {
  const pattern = Predicate.isString(which) ? { urlPattern: String.replace(which, /[?\\]/g, "\\$&") } : which
  const { resourceType, urlPattern = "*" } = pattern
  const url = toRegExp(urlPattern)
  return {
    pattern,
    answer,
    fits: (asked) => url.test(asked.request.url) && (resourceType === undefined || resourceType === asked.resourceType)
  }
}

const toServerRequest = ({ request }: Asked) => {
  const { headers, method, postDataEntries = [], url } = request
  const body = Array.map(
    postDataEntries,
    ({ bytes = "" }) => new Uint8Array(Result.getOrElse(Base64.decode(bytes), () => []))
  )
  const web = new Request(url, { method, headers, ...(Array.isArrayNonEmpty(body) && { body: new Blob(body) }) })
  return HttpServerRequest.fromWeb(web).modify({ url })
}

/** The rules in place, and what they make of a request: a response, `pass` or `block`. */
export interface Rules {
  readonly add: OnRequest
  readonly answerTo: (asked: Asked) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, Scope.Scope>
}
export const make = (changed: (patterns: ReadonlyArray<Pattern>) => Effect.Effect<unknown>): Rules => {
  const rules = new Set<Rule>()
  const tell = Effect.suspend(() => changed(Array.map(Array.fromIterable(rules), ({ pattern }) => pattern)))
  return {
    add: (which, answer): Effect.Effect<void, never, Scope.Scope> => {
      const rule = toRule(which, answer)
      return Effect.asVoid(Effect.acquireRelease(
        Effect.andThen(Effect.sync(() => rules.add(rule)), tell),
        () => Effect.andThen(Effect.sync(() => rules.delete(rule)), tell)
      ))
    },
    answerTo: Effect.fnUntraced(function*(asked) {
      for (const { answer, fits } of Array.reverse(rules)) {
        const given = fits(asked) ? yield* answer(toServerRequest(asked)) : pass
        if (given !== pass) return given
      }
      return pass
    })
  }
}
