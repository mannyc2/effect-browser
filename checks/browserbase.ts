/** Stands in for the hosted browser in this test bench: the same layer names, on a Chromium of this machine. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Context, DateTime, Effect, Layer } from "effect"

class Session extends Context.Service<Session, { readonly id: string; readonly expiresAt: DateTime.Utc }>()(
  "@effect-browser/browserbase/Session"
) {}
const layer = Chromium.layer.pipe(
  Layer.provide(NodeServices.layer),
  Layer.merge(
    Layer.effect(
      Session,
      Effect.map(DateTime.now, (now) => ({ id: "stand-in", expiresAt: DateTime.add(now, { hours: 6 }) }))
    )
  )
)
export const Browserbase = { layer, Session, layerSession: (_: object) => layer, layerId: (_: string) => layer }
