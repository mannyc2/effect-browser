/** Leaves a page though it hangs. Chrome would wait until its script is over, and one that runs for ever never is. */
import * as Runtime from "@effect-browser/cdp/Runtime"
import * as Effect from "effect/Effect"
import type { ScriptThrew } from "../../PageError.ts"
import type { Failure, Session } from "./session.ts"

/** How long the page has to say where it is, and then to show that it was only busy. */
const patience = "1 second"
const patienceWithBusy = "2 seconds"

export interface Leaving {
  /** Where the page is that is to be left. For one that hangs, so that it doesn't say, where Chrome last said it is. */
  readonly address: Effect.Effect<string, Failure | ScriptThrew>
  /** Ends the script of a page that didn't say where it is and still says nothing. */
  readonly freed: Effect.Effect<void>
}

/** `asked` has the page say where it is, `known` is what Chrome said, and `stop` keeps the page from going elsewhere. */
export const make = (
  { asked, known, stop, tell }: {
    readonly asked: Effect.Effect<string, Failure | ScriptThrew>
    readonly known: Effect.Effect<string, Failure>
    readonly stop: Effect.Effect<void>
    readonly tell: Session["tell"]
  }
): Leaving => {
  let isSilent = false
  const says = (silent: boolean) =>
    Effect.sync(() => {
      isSilent = silent
    })
  return {
    address: Effect.tap(asked, () => says(false)).pipe(
      Effect.timeoutOrElse({ duration: patience, orElse: () => Effect.tap(known, () => says(true)) })
    ),
    freed: Effect.suspend(() =>
      isSilent
        // While a page is on its way elsewhere, Chrome asks it nothing, so that comes first.
        ? Effect.andThen(stop, asked).pipe(
          Effect.timeoutOrElse({
            duration: patienceWithBusy,
            // Where no script runs any more, Chrome ends the next one, so that has to be ours and not one of the next page.
            orElse: () => Effect.andThen(tell(Runtime.terminateExecution()), Effect.timeoutOption(asked, "1 second"))
          }),
          Effect.ignore
        )
        : Effect.void
    )
  }
}
