/** BrowserTools: what a model does with them, and what it reads. */
import { assert, it } from "@effect/vitest"
import * as Browser from "effect-browser/Browser"
import * as BrowserTools from "effect-browser/BrowserTools"
import * as Page from "effect-browser/Page"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Chat from "effect/ai/Chat"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import type { Events, Tab } from "../src/internal/page/pageTypes.ts"
import { trusted } from "../src/internal/page/trusted.ts"
import { difference } from "../src/internal/tools/difference.ts"
import { play, ref, type Step } from "./model.ts"

const site = TestBrowser.layer({
  "https://news.example": `<title>News</title>
    <form action="/results"><label>Search <input name="q"></label><button>Go</button></form>
    <a href="/terms" target="_blank">Terms</a>`,
  "https://news.example/results": `<title>Results</title><h1>3 results</h1>`,
  "https://news.example/terms": `<title>Terms</title><p>Be nice.</p>`
})

/** The tools on the pages of a made-up web. */
const toolsOn = (web: typeof site) => Layer.provideMerge(BrowserTools.layer, web)

/** One model's run with these steps, and what the tools said, without the numbers of the refs. */
const played = Effect.fnUntraced(function*(steps: ReadonlyArray<Step>) {
  const said: Array<string> = []
  const chat = yield* Chat.empty
  yield* chat.streamText({ prompt: "Go on.", toolkit: BrowserTools.toolkit, maxSteps: steps.length + 1 }).pipe(
    Stream.runDrain,
    Effect.provide(play(steps, "Done.", (line) => said.push(line)))
  )
  return Array.map(
    Array.filter(said, String.startsWith("<- ")),
    (answer) => String.replace(String.slice(answer, 3), /\[e\d+ /g, "[")
  )
})
/** Lets a minute pass, a second at a time, so that whatever waits comes to its turn in between. */
const minute = Effect.repeat(
  Effect.andThen(Effect.repeat(Effect.yieldNow, { times: 50 }), TestClock.adjust("1 second")),
  { times: 60 }
)
/** A page that says nothing to our scripts until its next act is done, which takes this long. */
const silent = Effect.fnUntraced(function*(page: Tab, seconds: number) {
  const done = yield* Deferred.make<void>()
  const perform: Tab["perform"] = (act) =>
    Effect.sleep(`${seconds} seconds`).pipe(
      Effect.andThen(page.perform(act)),
      Effect.ensuring(Deferred.succeed(done, undefined))
    )
  const send: Tab["send"] = (method, ...params) => Effect.andThen(Deferred.await(done), page.send(method, ...params))
  return { ...page, perform, send }
})

it.effect("a model reads what each of its calls changed", () =>
  Effect.gen(function*() {
    const answers = yield* played([
      { tool: "goto", params: () => ({ url: "file:///etc/passwd" }) },
      { tool: "goto", params: () => ({ url: "https://news.example" }) },
      { tool: "fill", params: (last: string) => ({ field: ref(last, /textbox "Search"/), text: "effect" }) },
      { tool: "press", params: () => ({ keys: "Enter" }) },
      { tool: "back", params: () => ({}) },
      { tool: "click", params: (last: string) => ({ on: ref(last, /link "Terms"/) }) },
      { tool: "press", params: () => ({ keys: "Ctrl+A" }) },
      { tool: "switch_tab", params: () => ({ tab: "1" }) }
    ])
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
  }).pipe(Effect.provide(toolsOn(site))))

it.effect("a long page is read to its end, and a search shows only what is around the words", () => {
  const words = Array.join(Array.map(Array.range(1, 3000), (n) => `word${n}`), " ")
  return Effect.gen(function*() {
    yield* Page.goto("https://long.example")
    const [first = "", rest = "", past, found = "", many = ""] = yield* played([
      { tool: "look", params: () => ({}) },
      { tool: "look", params: () => ({ from: 20_000 }) },
      { tool: "look", params: () => ({ from: 1_000_000 }) },
      { tool: "find", params: () => ({ text: "Word2000" }) },
      { tool: "find", params: () => ({ text: "line" }) }
    ])
    const [shown, cut = ""] = String.split(first, "\n… cut here, ")
    assert.strictEqual(cut, `${rest.length} characters more`)
    assert.include(String.replace(`${shown}${rest}`, /\n/g, " "), `${words} line 1 `)
    assert.strictEqual(past, "That was all.")
    assert.isAtMost(found.length, 1000)
    assert.match(found, /^….* word2000 .*…$/)
    assert.match(many, /^line 1 x+\nline 2 (.|\n)*\n… cut here, \d+ characters more$/)
  }).pipe(
    Effect.provide(toolsOn(TestBrowser.layer({
      "https://long.example": `<title>Long</title><p>${words}</p>${
        Array.join(Array.map(Array.range(1, 90), (n) => `<p>line ${n} ${String.repeat("x", 100)}</p>`), "")
      }`
    })))
  )
})

it.effect("a model reads first what came, and how much it doesn't see", () => {
  const paragraphs = (count: number, text: string) =>
    Array.join(Array.map(Array.range(1, count), (n) => `<p>${text} ${n} ${String.repeat("x", 150)}</p>`), "")
  return Effect.gen(function*() {
    yield* Page.goto("https://shop.example")
    const before = yield* Page.outline
    yield* Page.evaluate(Schema.Void, () => {
      for (const paragraph of document.querySelectorAll("section p")) paragraph.prepend("New ")
    })
    assert.match(difference(before, yield* Page.outline), /^\+ New Old 1 (.|\n)*\n… cut here, \d+ characters more$/)
  }).pipe(Effect.provide(TestBrowser.layer({
    "https://shop.example": `${paragraphs(150, "Menu")}<section>${paragraphs(60, "Old")}</section>`
  })))
})

it.effect("a model chooses several in a list that takes them", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://days.example")
    const [, chosen = ""] = yield* played([
      { tool: "look", params: () => ({}) },
      { tool: "select", params: (last) => ({ field: ref(last, /listbox/), options: ["Monday", "Friday"] }) }
    ])
    assert.include(chosen, "Monday, Friday")
  }).pipe(
    Effect.provide(toolsOn(TestBrowser.layer({
      "https://days.example": `<label>Days <select multiple>
        <option>Monday</option><option>Tuesday</option><option>Friday</option></select></label>`
    })))
  ))

it.effect("what a model asked for together with a call that fails isn't done, but it reads and goes on", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://news.example")
    const tools = yield* BrowserTools.toolkit
    const said = <E>(all: Stream.Stream<{ readonly result: unknown }, E>) =>
      Effect.map(Stream.runCollect(all), (all) => trusted<string>(Array.last(all).pipe(Option.getOrThrow).result))
    const press = Effect.flatMap(tools.handle("press", { keys: "Tab" }), said)
    const [failed, after, read] = yield* Effect.all([
      Effect.flatMap(tools.handle("fill", { field: "e999", text: "Oslo" }), said),
      press,
      Effect.flatMap(tools.handle("look", {}), said)
    ], { concurrency: 3 })
    assert.include(failed, "nothing matches e999")
    assert.strictEqual(after, "This wasn't done, as a call before it failed.")
    assert.include(read, "News")
    assert.deepStrictEqual(Array.drop(yield* TestBrowser.acts, 1), [])
    yield* press
    assert.deepStrictEqual(Array.drop(yield* TestBrowser.acts, 1), ["press Tab"])
  }).pipe(Effect.provide(toolsOn(site))))

it.effect("a model goes on in a new tab where its last one has gone", () =>
  Effect.gen(function*() {
    yield* Page.close
    const goto = { tool: "goto", params: () => ({ url: "https://news.example/terms" }) }
    assert.deepStrictEqual(yield* played([goto]), ["Terms (https://news.example/terms)\nBe nice."])
    assert.strictEqual((yield* Browser.pages).length, 1)
  }).pipe(Effect.provide(toolsOn(site))))

it.effect("what follows a model goes on where the tab that it was in closes", () =>
  Effect.gen(function*() {
    const seen: Array<string> = []
    yield* Page.changes.pipe(
      Stream.runForEach(({ after = "", element }) => Effect.sync(() => seen.push(`${element.name}: ${after}`))),
      Effect.forkScoped({ startImmediately: true })
    )
    yield* played([
      { tool: "goto", params: () => ({ url: "https://news.example" }) },
      { tool: "click", params: (last) => ({ on: ref(last, /link "Terms"/) }) }
    ])
    yield* Page.close
    yield* Effect.repeat(Effect.yieldNow, { times: 20 })
    yield* played([
      { tool: "look", params: () => ({}) },
      { tool: "fill", params: (last) => ({ field: ref(last, /textbox "Search"/), text: "effect" }) }
    ])
    yield* Effect.repeat(Effect.yieldNow, { times: 20 })
    assert.include(seen, "Search: effect")
  }).pipe(Effect.scoped, Effect.provide(toolsOn(site))))

it.effect("a slow server is no page that hangs", () =>
  Effect.gen(function*() {
    const page = yield* silent(yield* Page.Page, 17)
    const goto = { tool: "goto", params: () => ({ url: "https://news.example/terms" }) }
    const answers = yield* Effect.forkChild(
      played([goto]).pipe(Effect.provide(BrowserTools.layer), Effect.provideService(Page.Page, page))
    )
    yield* minute
    assert.deepStrictEqual(yield* Fiber.join(answers), ["Terms (https://news.example/terms)\nBe nice."])
  }).pipe(Effect.provide(site)))

it.effect("a picture that never comes keeps a model from nothing else", () =>
  Effect.gen(function*() {
    const page = { ...(yield* Page.Page), screenshot: () => Effect.never }
    const answers = yield* Effect.forkChild(
      played([
        { tool: "screenshot", params: () => ({}) },
        { tool: "goto", params: () => ({ url: "https://news.example/terms" }) }
      ]).pipe(Effect.provide(BrowserTools.layer), Effect.provideService(Page.Page, page))
    )
    yield* minute
    assert.deepStrictEqual(yield* Fiber.join(answers), [
      "The page doesn't answer. It may be busy: wait for it, or go elsewhere.",
      "Terms (https://news.example/terms)\nBe nice."
    ])
  }).pipe(Effect.provide(site)))

it.effect("a person may take a while to answer a box", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://news.example")
    const page = yield* silent(yield* Page.Page, 40)
    const on: Tab["on"] = <K extends keyof Events>(event: K) =>
      event === "Page.javascriptDialogOpening"
        ? Stream.map(page.outlines, (box) => trusted<Events[K][0]>(box))
        : page.on(event)
    const steps = [
      { tool: "look", params: () => ({}) },
      { tool: "fill", params: (last: string) => ({ field: ref(last, /textbox "Search"/), text: "effect" }) }
    ]
    const answers = yield* Effect.forkChild(
      played(steps).pipe(Effect.provide(BrowserTools.layer), Effect.provideService(Page.Page, { ...page, on }))
    )
    yield* minute
    assert.strictEqual((yield* Fiber.join(answers))[1], `+ [textbox "Search" = "effect"]`)
  }).pipe(Effect.provide(site)))
