/** Where a Chrome or a Node program that listens on an HTTP address takes WebSockets. */
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

const Listening = /*#__PURE__*/ Schema.Struct({ webSocketDebuggerUrl: Schema.String })

/** Chrome names the session of the whole browser. Node has none, only its one target. */
export const webSocketAt = (address: string, headers: Readonly<Record<string, string>>) => {
  const get = <A, I>(path: string, schema: Schema.Codec<A, I>) =>
    HttpClient.get(`${String.replace(address, /\/$/, "")}/json/${path}`, { headers }).pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
      Effect.scoped
    )
  return get("version", Listening).pipe(
    Effect.catchTag("SchemaError", () => Effect.map(get("list", Schema.NonEmptyArray(Listening)), ([first]) => first)),
    Effect.map(({ webSocketDebuggerUrl }) => webSocketDebuggerUrl)
  )
}
