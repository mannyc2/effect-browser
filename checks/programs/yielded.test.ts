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
  toolkit: BrowserTools.toolkit,
  policy: { toolResultBounds: { maxBytes: 2_000_000 } }
})
const sight = {
  load: () =>
    Effect.map(
      Page.screenshot,
      ({ data, mediaType }) => Prompt.make([{ role: "user", content: [{ type: "file", mediaType, data }] }])
    )
}

const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } }
/** Opens a page, takes a picture of it, then answers. `seen` gets what it was given each time. */
const scripted = (seen: Array<Prompt.Prompt>) =>
  Model.make(
    "scripted",
    "scripted",
    Layer.effect(
      LanguageModel.LanguageModel,
      LanguageModel.make({
        generateText: () => Effect.succeed([{ type: "text", text: "Nothing." }]),
        streamText: ({ prompt }) => {
          const turn = seen.push(prompt)
          return turn < 3
            ? Stream.make(
              turn === 1
                ? { type: "tool-call", id: "1", name: "goto", params: { url: "https://news.example" } }
                : { type: "tool-call", id: "2", name: "screenshot", params: {} },
              { type: "finish", reason: "tool-calls", usage }
            )
            : Stream.make(
              { type: "text-start", id: "t" },
              { type: "text-delta", id: "t", delta: "Nothing." },
              { type: "text-end", id: "t" },
              { type: "finish", reason: "stop", usage }
            )
        }
      })
    )
  )
const pictures = ({ content }: Prompt.Prompt) =>
  content.flatMap((message) => message.role === "user" ? message.content : []).filter(({ type }) => type === "file")
const answers = ({ content }: Prompt.Prompt) =>
  content.flatMap((message) => message.role === "tool" ? message.content : []).flatMap((part) =>
    part.type === "tool-result" ? [part] : []
  )
/** Pictures as large as those of a real page: the test browser's own is a few bytes. */
const large = Effect.updateService(Page.Page, (page) => ({
  ...page,
  screenshot: (part, scale) =>
    Effect.map(
      page.screenshot(part, scale),
      ({ box, mediaType, shownAt }) => new Page.Screenshot({ mediaType, data: new Uint8Array(200_000), box, shownAt })
    )
}))

it.effect("a Yielded agent uses the tools, and sees its tab as it is at each turn", () =>
  Effect.gen(function*() {
    const seen: Array<Prompt.Prompt> = []
    const { output } = yield* AgentRuntime.run(reader, "What is new?", { transientContext: sight }).pipe(
      Effect.provide(BrowserTools.layer),
      Effect.provide(InMemory.layer),
      Effect.provide(scripted(seen)),
      large
    )
    assert.strictEqual(output, "Nothing.")
    assert.deepStrictEqual(yield* TestBrowser.acts, ["go to https://news.example"])
    // One picture each time, and not those of the turns before.
    assert.deepStrictEqual(seen.map((prompt) => pictures(prompt).length), [1, 1, 1])
    const news = "News (https://news.example/)\n# Nothing new"
    assert.deepStrictEqual(seen.map((prompt) => answers(prompt).map(({ result }) => result)), [
      [],
      [news],
      [news, "The tab as it is now."]
    ])
    // The picture that the tool took is a picture still, and not words that say it was too large.
    const taken = seen.flatMap(answers).flatMap(({ modelOutput }) => modelOutput ?? [])
    assert.deepStrictEqual(taken.map(({ type }) => type), ["file"])
  }).pipe(Effect.provide(site)))
