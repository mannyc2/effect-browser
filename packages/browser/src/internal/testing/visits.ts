/** Where one tab of a test's browser goes, and the way back. The documents come from the rules or from the test's site. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { Window } from "happy-dom"
import { NotLoaded, type Reason } from "../../PageError.ts"
import { withoutSecrets } from "../page/addresses.ts"
import { type Asked, block, pass, type Rules } from "../page/requests.ts"

/** What the tab has, and does with a window that it comes to. */
export interface Tab {
  readonly rules: Rules
  /** The HTML of each address. */
  readonly site: ReadonlyMap<string, string>
  readonly blank: Window
  readonly open: (url: string, html: string) => Window
  /** Fails once the tab is closed. */
  readonly running: Effect.Effect<void, Reason>
  readonly arrived: (url: string, sameDocument: boolean) => Effect.Effect<void>
}
interface Visit {
  readonly url: string
  readonly request: Asked["request"]
  /** Links within a document lead to other visits of the same one. Loaded again, it has another window. */
  readonly document: { window: Window }
}
export interface Visits {
  /** The window that shows. */
  readonly now: () => Window
  /** Goes to an address, to which a form may post this body. */
  readonly visit: (to: string, body?: string) => Effect.Effect<void, Reason>
  readonly back: (reached: Effect.Effect<void, Reason>) => Effect.Effect<void, Reason>
  readonly reload: Effect.Effect<void, Reason>
}

const withoutFragment = /*#__PURE__*/ String.replace(/#.*/s, "")
const notLoaded = (url: string, why: string) => new NotLoaded({ url: withoutSecrets(url), why })

export const make = ({ arrived, blank, open, rules, running, site }: Tab): Visits => {
  const visited: Array<Visit> = []
  let window = blank

  const load = Effect.fnUntraced(
    function*({ request, url }: Pick<Visit, "request" | "url">): Effect.fn.Return<Window, Reason> {
      const asked = { request, resourceType: "Document" } as const
      const read = (answer: HttpServerResponse.HttpServerResponse): Effect.Effect<string | undefined, NotLoaded> => {
        if (answer === block) return Effect.fail(notLoaded(url, "a rule blocks it"))
        if (answer === pass) return Effect.succeed(site.get(String.replace(url, /[?#].*/s, "")))
        return Effect.promise(() => HttpServerResponse.toWeb(answer).text())
      }
      const html = yield* Effect.scoped(Effect.flatMap(rules.answerTo(asked), read))
      if (html === undefined) return yield* notLoaded(url, "the test has no page there")
      // The tab may have been closed while a rule thought about it.
      yield* running
      return open(url, html)
    }
  )
  const show = (next: Window, url: string) => {
    const sameDocument = next === window
    window = next
    return arrived(url, sameDocument)
  }

  return {
    now: () => window,
    visit: Effect.fnUntraced(function*(to: string, body?: string): Effect.fn.Return<void, Reason> {
      const { href: url } = yield* Effect.fromResult(Url.fromString(to)).pipe(
        Effect.mapError(() => notLoaded(to, "this is no address"))
      )
      const here = Array.last(visited)
      const isWithin = body === undefined && String.includes(url, "#") &&
        withoutFragment(url) === withoutFragment(window.location.href)
      if (isWithin && Option.isSome(here)) {
        window.history.pushState(null, "", url)
        if (url !== here.value.url) visited.push({ ...here.value, url })
        return yield* show(window, url)
      }
      const request: Asked["request"] = {
        url: withoutFragment(url),
        ...(body === undefined ? { method: "GET", headers: {} } : {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          postDataEntries: [{ bytes: Base64.encode(body) }]
        })
      }
      const next = yield* load({ url, request })
      visited.push({ url, request, document: { window: next } })
      yield* show(next, url)
    }),
    back: Effect.fnUntraced(function*(reached: Effect.Effect<void, Reason>) {
      const before = Array.get(visited, visited.length - 2)
      if (Option.isNone(before)) return yield* new NotLoaded({ url: "the page before this one", why: "there is none" })
      const { document, url } = before.value
      yield* reached
      if (document.window === window) window.history.replaceState(null, "", url)
      else document.window = yield* load(before.value)
      visited.pop()
      yield* show(document.window, url)
    }),
    reload: Effect.gen(function*() {
      const here = Array.last(visited)
      if (Option.isNone(here)) return
      const { document, url } = here.value
      document.window = yield* load(here.value)
      yield* show(document.window, url)
    })
  }
}
