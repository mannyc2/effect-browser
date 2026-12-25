/** Pictures of a page as it changes, at the pace of whoever looks: Chrome makes the next one when this one is dealt with. */
import { Cdp, Page } from "@effect-browser/cdp"
import { Effect } from "effect"
import { Base64 } from "effect/encoding"

export const screencast = <E, R>(look: (jpeg: Uint8Array) => Effect.Effect<void, E, R>) =>
  Effect.gen(function*() {
    yield* Cdp.answer(Page.screencastFrame, ({ data }) => Effect.flatMap(Effect.fromResult(Base64.decode(data)), look))
    yield* Page.enable()
    yield* Page.startScreencast({ format: "jpeg", quality: 60 })
  })
