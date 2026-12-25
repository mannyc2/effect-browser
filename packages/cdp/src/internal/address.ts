/** Where a Chrome or a Node program listens, and what of its address others may see. */
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Headers from "effect/http/Headers"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { innermost, lost } from "./failures.ts"

const kinds = { http: /^https?:$/, ws: /^(ws|http)s?:$/ }
/** The parts of an address. One that can't be read isn't shown, as nobody knows where in it a key is. */
export const parsed = (address: string, kind: "http" | "ws") =>
  Effect.fromResult(Url.fromString(address)).pipe(
    Effect.filterOrFail(({ protocol }) => kinds[kind].test(protocol)),
    Effect.mapError(() => lost(`The address isn't one like ${kind}://127.0.0.1:9222.`))
  )

/**
 * The failure to connect to an address. A platform's error may have all of the address in it, or some of it, and a key may be
 * anywhere there. So of each address only the host is left.
 */
export const unreached = ({ host, protocol }: URL) => (cause: unknown) => {
  const why = String.replace(
    innermost(cause),
    /(\w[\w+.-]*:\/\/)(?:[^\s/?#"']*@)?([^\s/?#"')]*)[^\s"']*?(?=\)*(?:[\s"']|$))/g,
    "$1$2"
  )
  return lost(`${protocol}//${host}: ${why}`)
}

const Listening = /*#__PURE__*/ Schema.Struct({ webSocketDebuggerUrl: Schema.String })
const decoded = /*#__PURE__*/ Schema.decodeOption(Schema.StringFromUriComponent)
const plainly = (part: string) => Option.getOrElse(decoded(part), () => part)

/**
 * The WebSocket that something listens at, and the headers to go there with. Chrome names the session of the whole browser.
 * Node has none, only its one target. What the address has besides the host, such as a key, is for a service in front of Chrome,
 * which wants it each time.
 */
export const webSocketAt = /*#__PURE__*/ Effect.fnUntraced(
  function*(address: string, given: Readonly<Record<string, string>>) {
    const at = yield* parsed(address, "http")
    const user = `${plainly(at.username)}:${plainly(at.password)}`
    const headers = Headers.fromInput({
      ...(user !== ":" && { authorization: `Basic ${Base64.encode(user)}` }),
      ...given
    })
    const get = <A, I>(path: string, schema: Schema.Codec<A, I>) =>
      HttpClient.get(
        Url.mutate(at, (url) => {
          url.pathname = `${String.replace(url.pathname, /\/$/, "")}/json/${path}`
          url.username = ""
          url.password = ""
        }),
        { headers }
      ).pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
        Effect.scoped
      )
    const { webSocketDebuggerUrl } = yield* get("version", Listening).pipe(
      Effect.catchTag(
        "SchemaError",
        () => Effect.map(get("list", Schema.NonEmptyArray(Listening)), ([first]) => first)
      ),
      Effect.mapError(unreached(at))
    )
    const url = Url.mutate(
      yield* parsed(webSocketDebuggerUrl, "ws"),
      ({ searchParams }) =>
        at.searchParams.forEach((value, name) => {
          if (!searchParams.has(name)) searchParams.append(name, value)
        })
    )
    return { headers, url: url.href }
  }
)
