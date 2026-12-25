/** A Yielded agent takes the tools as they are, and sees its tab before each of its turns, as the README has it. */
import { assert, it } from "@effect/vitest"
import { Agent, AgentRuntime, InMemory, Output } from "@yielded/agent"
import { Effect, Layer, Schema, Stream } from "effect"
import { BrowserTools, Page, TestBrowser } from "effect-browser"
import { LanguageModel, Model, Prompt } from "effect/ai"

const site = TestBrowser.layer({ "https://news.example": `<title>News</title><h1>Nothing new</h1>` })
const reader = Agent.make("reader", {
  input: Schema.String,
  output: Output.text(Schema.String),
  instructions: "Answer with the help of the browser.",
  toolkit: BrowserTools.toolkit
})
const sight = {
  load: () =>
    Effect.map(
      Page.screenshot,
      ({ data, mediaType }) => Prompt.make([{ role: "user", content: [{ type: "file", mediaType, data }] }])
    )
}

const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } }
/** Opens a page, then answers. `seen` gets what it was given each time. */
const scripted = (seen: Array<Prompt.Prompt>) =>
  Model.make(
    "scripted",
    "scripted",
    Layer.effect(
      LanguageModel.LanguageModel,
      LanguageModel.make({
        generateText: () => Effect.succeed([{ type: "text", text: "Nothing." }]),
        streamText: ({ prompt }) =>
          seen.push(prompt) === 1
            ? Stream.make(
              { type: "tool-call", id: "1", name: "goto", params: { url: "https://news.example" } },
              { type: "finish", reason: "tool-calls", usage }
            )
            : Stream.make(
              { type: "text-start", id: "t" },
              { type: "text-delta", id: "t", delta: "Nothing." },
              { type: "text-end", id: "t" },
              { type: "finish", reason: "stop", usage }
            )
      })
    )
  )
const pictures = ({ content }: Prompt.Prompt) =>
  content.flatMap((message) => message.role === "user" ? message.content : []).filter(({ type }) => type === "file")
const answers = ({ content }: Prompt.Prompt) =>
  content.flatMap((message) => message.role === "tool" ? message.content : []).flatMap((part) =>
    part.type === "tool-result" ? [part.result] : []
  )

it.effect("a Yielded agent uses the tools, and sees its tab as it is at each turn", () =>
  Effect.gen(function*() {
    const seen: Array<Prompt.Prompt> = []
    const { output } = yield* AgentRuntime.run(reader, "What is new?", { transientContext: sight }).pipe(
      Effect.provide(BrowserTools.layer),
      Effect.provide(InMemory.layer),
      Effect.provide(scripted(seen))
    )
    assert.strictEqual(output, "Nothing.")
    assert.deepStrictEqual(yield* TestBrowser.acts, ["go to https://news.example"])
    // One picture each time, and not those of the turns before.
    assert.deepStrictEqual(seen.map((prompt) => pictures(prompt).length), [1, 1])
    assert.deepStrictEqual(seen.map(answers), [[], ["News (https://news.example/)\n# Nothing new"]])
  }).pipe(Effect.provide(site)))
