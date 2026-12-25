import { Effect, Schema, Stream } from "effect"
import { BrowserTools } from "effect-browser"
import { Chat } from "effect/ai"

const Flight = Schema.Struct({ airline: Schema.String, price: Schema.Number })

export const cheapest = Effect.gen(function*() {
  const chat = yield* Chat.empty
  yield* chat.streamText({
    prompt: "What is the cheapest flight from Lisbon to Oslo on 3 May?",
    toolkit: BrowserTools.toolkit,
    maxSteps: 50
  }).pipe(Stream.runDrain)
  const answer = yield* chat.generateObject({ prompt: "Give your answer.", schema: Flight })
  return answer.value
}).pipe(Effect.provide(BrowserTools.layer))
