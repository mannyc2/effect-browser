import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Cause, Effect, Exit, Layer } from "effect"
import { Browser, Page } from "effect-browser"
import { DecisionModel } from "effect/ai"
import { play, ref, type Step } from "../packages/browser/test/model.ts"
import { cheapest } from "./programs/06-agent.ts"
import { careful } from "./programs/09-guard.ts"
import { web } from "./web.ts"

const steps: ReadonlyArray<Step> = [
  { tool: "goto", params: () => ({ url: "https://flights.example" }) },
  { tool: "fill", params: (last) => ({ field: ref(last, /textbox "From"/), text: "Lisbon" }) },
  { tool: "look", params: () => ({}) },
  { tool: "click", params: (last) => ({ on: ref(last, /button "Accept"/) }) },
  { tool: "look", params: () => ({}) },
  { tool: "fill", params: (last) => ({ field: ref(last, /textbox "From"/), text: "Lisbon" }) },
  { tool: "look", params: () => ({}) },
  { tool: "fill", params: (last) => ({ field: ref(last, /textbox "To"/), text: "Oslo" }) },
  { tool: "look", params: () => ({}) },
  { tool: "select", params: (last) => ({ field: ref(last, /combobox "Day"/), options: ["3 May"] }) },
  { tool: "press", params: () => ({ keys: "Tab" }) },
  { tool: "press", params: () => ({ keys: "Enter" }) },
  { tool: "screenshot", params: () => ({}) },
  { tool: "find", params: () => ({ text: "Tejo" }) },
  { tool: "click", params: (last) => ({ on: ref(last, /Buy now/) }) },
  { tool: "find", params: () => ({ text: "Tejo" }) },
  { tool: "click", params: (last) => ({ on: ref(last, /Details/) }) },
  { tool: "tabs", params: () => ({}) },
  { tool: "switch_tab", params: () => ({ tab: "1" }) },
  { tool: "scroll", params: () => ({ by: 300 }) },
  { tool: "wait", params: () => ({ until: "changed", seconds: 0.5 }) }
]
const decisions = Layer.effect(
  DecisionModel.DecisionModel,
  DecisionModel.make({
    decide: ({ state }) =>
      Effect.succeed({
        answers: {
          spends: { _tag: "Probability", probability: /"name":"Buy/.test(JSON.stringify(state)) ? 0.97 : 0.02 }
        },
        usage: { inputTokens: 1, outputTokens: 1 }
      })
  })
)
const lines: Array<string> = []
const run = (name: string, program: Effect.Effect<unknown, unknown, never>) =>
  program.pipe(
    Effect.exit,
    Effect.map((exit) =>
      console.log(name, Exit.isSuccess(exit) ? JSON.stringify(exit.value) : Cause.pretty(exit.cause))
    )
  )
const answer = { airline: "Tejo Airways", price: 94 }
const on = <A, E>(agent: Effect.Effect<A, E, any>, log: (line: string) => void) =>
  Effect.gen(function*() {
    const result = yield* agent
    const tabs = yield* Browser.pages
    return { result, title: yield* Page.title, tabs: tabs.length }
  }).pipe(
    web,
    Effect.provide(play(steps, answer, log)),
    Effect.provide(decisions),
    Effect.timeout("50 seconds"),
    Effect.provide(Chromium.layer),
    Effect.provide(NodeServices.layer)
  ) as Effect.Effect<unknown, unknown, never>
const began = Date.now()
const quiet: Array<string> = []
await Effect.runPromise(
  Effect.all([
    run(
      "cheapest:",
      on(cheapest, (line) => lines.push(`${Date.now() - began} ${line}`))
    ),
    run("careful:", on(careful, (line) => quiet.push(line)))
  ], { concurrency: 2 })
)
if (process.argv.includes("--all")) console.log(lines.join("\n"))
const refused = quiet.flatMap((line, i) => /Couldn't/.test(line) ? [quiet[i - 1]!, line] : [])
console.log("\nWhat was refused or failed with the spending guard:\n" + refused.join("\n"))
