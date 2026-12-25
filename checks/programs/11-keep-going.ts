import { Browserbase } from "@effect-browser/browserbase"
import { Effect } from "effect"
import { Browser, type Page } from "effect-browser"

export const run = <ShowError>(show: Effect.Effect<never, ShowError, Browser.Browser | Page.Page>) =>
  show.pipe(
    Browser.untilLost,
    Effect.timeoutOption("5 hours"),
    Effect.provide(Browserbase.layer),
    Effect.forever
  )
