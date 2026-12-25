/** BrowserTools: what a model does with them, and what it reads. */
import { assert, it } from "@effect/vitest"
import * as BrowserTools from "effect-browser/BrowserTools"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Chat from "effect/ai/Chat"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { play, ref } from "./model.ts"

const site = TestBrowser.layer({
  "https://news.example": `<title>News</title>
    <form action="/results"><label>Search <input name="q"></label><button>Go</button></form>
    <a href="/terms" target="_blank">Terms</a>`,
  "https://news.example/results": `<title>Results</title><h1>3 results</h1>`,
  "https://news.example/terms": `<title>Terms</title><p>Be nice.</p>`
})

it.effect("a model reads what each of its calls changed", () =>
  Effect.gen(function*() {
    const said: Array<string> = []
    const steps = [
      { tool: "goto", params: () => ({ url: "file:///etc/passwd" }) },
      { tool: "goto", params: () => ({ url: "https://news.example" }) },
      { tool: "fill", params: (last: string) => ({ field: ref(last, /textbox "Search"/), text: "effect" }) },
      { tool: "press", params: () => ({ keys: "Enter" }) },
      { tool: "back", params: () => ({}) },
      { tool: "click", params: (last: string) => ({ on: ref(last, /link "Terms"/) }) },
      { tool: "press", params: () => ({ keys: "Ctrl+A" }) },
      { tool: "switch_tab", params: () => ({ tab: "1" }) }
    ]
    yield* Effect.gen(function*() {
      const chat = yield* Chat.empty
      const run = chat.streamText({ prompt: "Search.", toolkit: BrowserTools.toolkit, maxSteps: steps.length + 1 })
      yield* Stream.runDrain(run)
    }).pipe(Effect.provide(Layer.merge(BrowserTools.layer, play(steps, "Done.", (line) => said.push(line)))))
    const answers = Array.map(
      Array.filter(said, String.startsWith("<- ")),
      (answer) => String.replace(String.slice(answer, 3), /\[e\d+ /g, "[")
    )
    const page = `News (https://news.example/)\n[textbox "Search" = ""]\n[button "Go"]\n[link "Terms"]`
    assert.deepStrictEqual(answers, [
      `"file:///etc/passwd" is no web address. Begin it with https://.`,
      page,
      `+ [textbox "Search" = "effect"]`,
      "Results (https://news.example/results?q=effect)\n# 3 results",
      page,
      "This opened tab 2, where you are now.\nTerms (https://news.example/terms)\nBe nice.",
      "Couldn't press Ctrl+A: nothing matches the key Ctrl. The nearest: Control.",
      page
    ])
    assert.strictEqual((yield* TestBrowser.acts).length, 5)
  }).pipe(Effect.provide(site)))
