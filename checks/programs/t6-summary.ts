import { Effect, Stream } from "effect"
import { BrowserTools } from "effect-browser"
import { Chat, Toolkit } from "effect/ai"

export const summary = Effect.gen(function*() {
  const chat = yield* Chat.empty
  const toolkit = Toolkit.make(BrowserTools.Look, BrowserTools.Find, BrowserTools.Screenshot)
  yield* chat.streamText({ prompt: "Read this page.", toolkit, maxSteps: 20 }).pipe(Stream.runDrain)
  return (yield* chat.generateText({ prompt: "Summarize it." })).text
}).pipe(Effect.provide(BrowserTools.layer))
