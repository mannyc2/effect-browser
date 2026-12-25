import { Duration, Effect } from "effect"
import { Act } from "effect-browser"

export const audited = <A, E, R>(agent: Effect.Effect<A, E, R>) =>
  agent.pipe(
    Act.transform((perform, act) =>
      Effect.timed(perform).pipe(
        Effect.flatMap(([took]) => Effect.log(`${Act.format(act)}: ${Duration.toMillis(took)} ms`))
      )
    ),
    Act.guard((act) => Effect.succeed(act._tag !== "Goto" || act.to.startsWith("https://shop.example/")))
  )
