import { Effect } from "effect"
import { Act } from "effect-browser"
import { Decision, DecisionModel } from "effect/ai"
import { cheapest } from "./06-agent.ts"

const Spending = Decision.make({
  input: Act.Act,
  decisions: { spends: Decision.probability({ instructions: "Doing this spends money." }) }
})

export const careful = cheapest.pipe(Act.guard(Effect.fnUntraced(function*(act) {
  if (act._tag !== "Click" && act._tag !== "Press") return
  const { answers } = yield* DecisionModel.decide(Spending, { input: act })
  if (answers.spends.probability > 0.5) return yield* Act.refuse("It would spend money.")
})))
