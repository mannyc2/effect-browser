import { Browserbase } from "@effect-browser/browserbase"
import { Effect } from "effect"
import { Browser, type Page } from "effect-browser"

type Part<E> = Effect.Effect<never, E, Browser.Browser | Page.Page>

export const station = <E1, E2>(capture: Part<E1>, agent: Part<E2>) =>
  Effect.gen(function*() {
    const browsers = yield* Browser.keep(Browserbase.layer)
    const onAny = <E>(part: Part<E>) => part.pipe(Browser.untilLost, Effect.provide(browsers.get), Effect.forever)
    return yield* Effect.all([onAny(capture), onAny(agent)], { concurrency: 2 })
  }).pipe(Effect.scoped)
