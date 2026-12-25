/** Pictures of a page as it changes, at the pace of whoever looks: Chrome is two or three ahead, and waits then. */
import { Cdp, Page } from "@effect-browser/cdp"
import { Effect, Semaphore } from "effect"
import { Base64 } from "effect/encoding"

export const screencast = <E, R>(look: (jpeg: Uint8Array) => Effect.Effect<void, E, R>) =>
  Effect.gen(function*() {
    const oneByOne = yield* Semaphore.make(1)
    yield* Cdp.answer(Page.screencastFrame, ({ data }) =>
      Effect.fromResult(Base64.decode(data)).pipe(Effect.flatMap(look), oneByOne.withPermit))
    yield* Page.enable()
    yield* Page.startScreencast({ format: "jpeg", quality: 60 })
  })
