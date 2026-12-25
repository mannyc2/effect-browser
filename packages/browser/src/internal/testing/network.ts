/** What stands where the network is for a real browser: the rules, and behind them the pages of the test. */
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Record from "effect/Record"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import type { BrowserWindow, Request, Response } from "happy-dom"
import { NotLoaded } from "../../PageError.ts"
import { withoutSecrets } from "../page/addresses.ts"
import { type Asked, block, pass, type Rules } from "../page/requests.ts"

/** What a request gets, or why it gets nothing. */
export type Answering = (
  asked: Asked
) => Effect.Effect<HttpServerResponse.HttpServerResponse, NotLoaded, Scope.Scope>

export const notLoaded = (url: string, why: string) => new NotLoaded({ url: withoutSecrets(url), why })
export const withoutFragment = /*#__PURE__*/ String.replace(/#.*/s, "")

/** `site` is the HTML of each address. */
export const make = (rules: Rules, site: ReadonlyMap<string, string>): Answering =>
  Effect.fnUntraced(function*(asked) {
    const { url } = asked.request
    const answer = yield* rules.answerTo(asked)
    if (answer === block) return yield* notLoaded(url, "a rule blocks it")
    if (answer !== undefined && answer !== pass) return answer
    const html = site.get(String.replace(url, /[?#].*/s, ""))
    if (html === undefined) return yield* notLoaded(url, "the test has no page there")
    return HttpServerResponse.html(html)
  })

/** What a script in a page gets that asks for something itself, as `Page.evaluate` may have it do by `fetch`. */
export const fetching = (answering: Answering) =>
  Effect.fnUntraced(function*(
    request: Request,
    window: BrowserWindow
  ): Effect.fn.Return<Response, NotLoaded, Scope.Scope> {
    const body = request.body === null ? undefined : yield* Effect.promise(() => request.arrayBuffer())
    const answer = yield* answering({
      resourceType: "Fetch",
      request: {
        url: withoutFragment(request.url),
        method: request.method,
        headers: Record.fromEntries(request.headers),
        postDataEntries: body === undefined ? [] : [{ bytes: Base64.encode(new Uint8Array(body)) }]
      }
    })
    const web = HttpServerResponse.toWeb(answer)
    const bytes = yield* Effect.promise(() => web.arrayBuffer())
    return new window.Response(bytes, { status: web.status, headers: Record.fromEntries(web.headers) })
  }, Effect.scoped)
