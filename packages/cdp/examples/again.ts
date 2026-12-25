/** Goes on with a new browser when the connection to the one before is lost. */
import type { Cdp } from "@effect-browser/cdp"
import { Effect, type Layer, Schedule } from "effect"

export const withAnother = <A, E, R, E2, R2>(
  program: Effect.Effect<A, E, R>,
  browser: Layer.Layer<Cdp.Session, E2, R2>
) =>
  program.pipe(
    // @effect-diagnostics-next-line strictEffectProvide:off
    Effect.provide(browser), // built anew each time
    Effect.retry({
      while: (error) => typeof error === "object" && error !== null && "because" in error && error.because === "lost",
      schedule: Schedule.exponential("100 millis"),
      times: 5
    })
  )
