import type { Effect } from "effect"
import { Browser } from "effect-browser"
import { HttpServerResponse } from "effect/http"

export const soldOut = <E, R>(checkout: Effect.Effect<void, E, R>) =>
  checkout.pipe(
    Browser.onRequest("https://api.shop.example/stock", HttpServerResponse.json({ inStock: false })),
    Browser.onRequest({ resourceType: "Font" }, Browser.block)
  )
