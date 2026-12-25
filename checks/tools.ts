/** Models on a page: tools of your own, pictures that follow the model, a model in a tab of its own, captions, and MCP. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Console, Effect, Layer, Schedule, Schema, Stream } from "effect"
import { Browser, BrowserTools, Moment, Page } from "effect-browser"
import { Chat, LanguageModel } from "effect/ai"
import { play, ref, type Step } from "../packages/browser/test/model.ts"
import { type Check, html, inWords, is, pages, runAll } from "./harness.ts"
import { narrate } from "./programs/08-narrate.ts"
import { moments, shopping, shoppingLayer, watchedAgent } from "./programs/swaps.ts"

const start = "https://start.example/"
/** One model's run with the scripted steps, and the answers it got. */
const played = (steps: ReadonlyArray<Step>, toolkit: any = BrowserTools.toolkit) => {
  const lines: Array<string> = []
  const run = Effect.gen(function*() {
    const chat = yield* Chat.empty
    yield* chat.streamText({ prompt: "Go on.", toolkit, maxSteps: 30 }).pipe(Stream.runDrain)
    return lines
  }).pipe(Effect.provide(play(steps, "Done.", (line) => lines.push(line))))
  return run as Effect.Effect<Array<string>, unknown, any>
}
const answers = (lines: ReadonlyArray<string>) =>
  lines.filter((line) => line.startsWith("<- ")).map((line) => line.slice(3))

const checks: Record<string, Check> = {
  "no way to the computer's files": Effect.gen(function*() {
    yield* Page.goto(start)
    const [file, view, own] = answers(
      yield* played([
        { tool: "goto", params: () => ({ url: "file:///etc/hosts" }) },
        { tool: "goto", params: () => ({ url: "view-source:file:///etc/hosts" }) },
        { tool: "goto", params: () => ({ url: "chrome://version" }) }
      ])
    )
    return is([file, view, own, yield* Page.url], [
      `"file:///etc/hosts" is no web address. Begin it with https://.`,
      `"view-source:file:///etc/hosts" is no web address. Begin it with https://.`,
      `"chrome://version" is no web address. Begin it with https://.`,
      start
    ])
  }).pipe(Effect.provide(BrowserTools.layer), pages({ "start.example/": html("Start", "") })),
  "a tool of your own": Effect.gen(function*() {
    yield* Page.goto(start)
    const seen = answers(
      yield* played([
        { tool: "add_to_cart", params: () => ({ product: "Tea" }) },
        { tool: "add_to_cart", params: () => ({ product: "Gold" }) },
        { tool: "find", params: () => ({ text: "cart" }) }
      ], shopping).pipe(Effect.provideService(Page.Patience, "500 millis"), Effect.provide(shoppingLayer))
    )
    return is(seen, [`the paragraph changed from "Cart: 0" to "Cart: 1"`, seen[1], "Cart: 1"]) ??
      (/"NotFound".*Add Gold/.test(seen[1]!) ? undefined : seen[1])
  }).pipe(
    pages({
      "start.example/": html(
        "Shop",
        `<p id="n">Cart: 0</p><button aria-label="Add Tea" onclick="n.textContent = 'Cart: ' + (+n.textContent.slice(6) + 1)">Add</button>`
      )
    })
  ),
  "pictures follow the model": Effect.gen(function*() {
    yield* Page.goto(start)
    const sizes: Array<number> = []
    yield* watchedAgent(
      Effect.gen(function*() {
        yield* Effect.sleep("300 millis")
        yield* played([
          { tool: "find", params: () => ({ text: "Open" }) },
          { tool: "click", params: (last) => ({ on: ref(last, /Open/) }) },
          { tool: "wait", params: () => ({ until: "still", seconds: 1 }) }
        ])
        yield* Effect.sleep("500 millis")
      }),
      (jpeg) => Effect.sync(() => sizes.push(jpeg.length))
    )
    // The second tab is covered in a pattern, which makes its pictures far larger.
    return sizes[0]! * 3 < sizes.at(-1)! ? undefined : `${sizes}`
  }).pipe(
    pages({
      "start.example/": html("One", `<a href="/two" target="_blank">Open</a>`),
      "start.example/two": html(
        "Two",
        `<div style="height:600px;background:repeating-conic-gradient(red 0 9deg,blue 0 18deg) 0 0/20px 20px"></div>`
      )
    })
  ),
  "a point of a picture, on a screen of finer pixels": Effect.gen(function*() {
    yield* Page.send("Emulation.setDeviceMetricsOverride", {
      width: 1600,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false
    })
    yield* Page.goto(start)
    let shown = ""
    const middle = () => {
      const [width = 0, height = 0] = shown.split(/\D+/).map(Number)
      return { on: { x: width / 2, y: height / 2 } }
    }
    const seen = answers(
      yield* played([{ tool: "screenshot", params: () => ({}) }, { tool: "click", params: middle }]).pipe(
        Effect.provide(BrowserTools.layer),
        Effect.updateService(Page.Page, (page) => ({
          ...page,
          screenshot: (...asked) =>
            Effect.tap(page.screenshot(...asked), (shot) =>
              Effect.map(Effect.orDie(inWords(shot)), (words) => {
                shown = words
              }).pipe(Effect.provideService(Page.Page, page)))
        }))
      )
    )
    return is([shown, seen[1]], ["1280x720 blue", `+ Hit`])
  }).pipe(pages({
    "start.example/": html(
      "Fine",
      `<button style="position:absolute;left:790px;top:440px;width:20px;height:20px;border:0;background:blue" onclick="document.body.append('Hit')"></button>`
    )
  })),
  "boxes, and tabs that keep their numbers": Effect.gen(function*() {
    yield* Page.goto(start)
    const click = (name: string) => ({
      tool: "click",
      params: (last: string) => ({ on: ref(last, new RegExp(`"${name}"`)) })
    })
    const go = (tab: string) => ({ tool: "switch_tab", params: () => ({ tab }) })
    const list = { tool: "tabs", params: () => ({}) }
    const said = answers(
      yield* played([
        go("1"),
        click("Delete all"),
        { tool: "look", params: () => ({}) },
        click("Two"),
        click("Three"),
        go("2"),
        click("Close"),
        list,
        go("2"),
        go("3")
      ]).pipe(Effect.provide(BrowserTools.layer))
    )
    const first = (answer = "") => answer.replace(/\[e\d+ /g, "[").split("\n")
    return is([first(said[1]), first(said[6])[0], first(said[7]), said[8], first(said[9])[0]], [
      [`A box asked "Really?", and the answer was Cancel.`, `A box said "Nothing done".`, "+ kept"],
      "This closed the tab. You are in tab 1 now.",
      ["1. One (https://start.example/), where you are", "3. Three (https://start.example/three)"],
      "There is no tab 2.",
      "Three (https://start.example/three)"
    ])
  }).pipe(pages({
    "start.example/": html(
      "One",
      `<button onclick="if (!confirm('Really?')) { alert('Nothing done'); out.textContent = 'kept' }">Delete all</button><p id="out"></p>
      <a href="/two" target="_blank">Two</a>`
    ),
    "start.example/two": html(
      "Two",
      `<a href="/three" target="_blank">Three</a> <button onclick="window.close()">Close</button>`
    ),
    "start.example/three": html("Three", "")
  })),
  "a click that makes the page hang": Effect.gen(function*() {
    yield* Page.goto(start)
    const [took, lines] = yield* Effect.timed(
      played([
        { tool: "look", params: () => ({}) },
        { tool: "click", params: (last) => ({ on: ref(last, /Count/) }) },
        { tool: "look", params: () => ({}) },
        { tool: "screenshot", params: () => ({}) },
        { tool: "goto", params: () => ({ url: "https://start.example/two" }) }
      ]).pipe(Effect.provide(BrowserTools.layer))
    )
    const [, click, look, screenshot, goto] = answers(lines)
    const seconds = Number.parseInt(String(took)) / 1e9
    return is([click, look, screenshot, goto, seconds < 55], [
      "This was done, but the page doesn't answer since. It may be busy: wait for it, or go elsewhere.",
      "The page doesn't answer. It may be busy: wait for it, or go elsewhere.",
      "The page doesn't answer. It may be busy: wait for it, or go elsewhere.",
      "Two (https://start.example/two)\nFine",
      true
    ])
  }).pipe(
    pages({
      "start.example/": html("Busy", `<button onclick="for (;;);">Count</button>`),
      "start.example/two": html("Two", "Fine")
    })
  ),
  "a model in a tab of its own": Effect.gen(function*() {
    yield* Page.goto(start)
    const inner = played([{ tool: "goto", params: () => ({ url: "https://start.example/two" }) }, {
      tool: "tabs",
      params: () => ({})
    }]).pipe(Effect.provide(BrowserTools.layer), Effect.provide(Page.layer))
    const outer = yield* Effect.gen(function*() {
      const its = yield* inner
      return [answers(its).at(-1), yield* Page.title, (yield* Browser.pages).length]
    }).pipe(Effect.provide(BrowserTools.layer))
    return is(outer, ["1. One (https://start.example/)\n2. Two (https://start.example/two), where you are", "One", 1])
  }).pipe(pages({ "start.example/": html("One", ""), "start.example/two": html("Two", "") })),
  "a window that closes itself": Effect.gen(function*() {
    yield* Page.goto(start)
    const seen = answers(
      yield* played([
        { tool: "click", params: () => ({ on: { x: 20, y: 20 } }) },
        { tool: "click", params: (last) => ({ on: ref(last, /button "Allow"/) }) },
        { tool: "look", params: () => ({}) }
      ]).pipe(Effect.provide(BrowserTools.layer))
    )
    const refs = seen.map((text) => /\[(e\d+) button/.exec(text)?.[1])
    const isSame = [refs[0] === refs[1], refs[1] === refs[2]]
    return is([...seen.map((text) => text.replace(/\[e\d+ /, "[ref ")), isSame], [
      "This opened tab 2, where you are now.\nWindow (https://start.example/window)\n[ref button \"Allow\"]",
      "This closed the tab. You are in tab 1 now.\nOne (https://start.example/)\n[ref button \"Sign in\"]\nHello Ada",
      "One (https://start.example/)\n[ref button \"Sign in\"]\nHello Ada",
      [false, true]
    ])
  }).pipe(pages({
    "start.example/": html(
      "One",
      `<button onclick="window.open('/window')" style="position:absolute;left:0;top:0;width:80px;height:40px">Sign in</button><p></p>`
    ),
    "start.example/window": html(
      "Window",
      `<button onclick="opener.document.querySelector('p').textContent = 'Hello Ada'; window.close()">Allow</button>`
    )
  })),
  "a window that is closed before the model gets there": Effect.gen(function*() {
    yield* Page.goto(start)
    const [, click = ""] = answers(
      yield* played([
        { tool: "look", params: () => ({}) },
        { tool: "click", params: (last) => ({ on: ref(last, /button "Sign in"/) }) }
      ]).pipe(Effect.provide(BrowserTools.layer))
    )
    return is(click, "+ Hello Ada\nThis opened a tab that has closed itself.")
  }).pipe(pages({
    "start.example/": html("One", `<button onclick="window.open('/window')">Sign in</button><p></p>`),
    "start.example/window": html(
      "Window",
      `<script>setTimeout(() => { opener.document.querySelector('p').textContent = 'Hello Ada'; window.close() }, 300)</script>`
    )
  })),
  "what follows a model goes on where its window closes": Effect.gen(function*() {
    yield* Page.goto(start)
    const told: Array<string> = []
    const follow = Page.changes.pipe(
      Stream.runForEach(({ after = "" }) => Effect.sync(() => told.push(after))),
      Effect.andThen(Effect.never)
    )
    const agent = played([
      { tool: "look", params: () => ({}) },
      { tool: "click", params: (last) => ({ on: ref(last, /button "Sign in"/) }) },
      { tool: "click", params: (last) => ({ on: ref(last, /button "Allow"/) }) },
      { tool: "click", params: (last) => ({ on: ref(last, /button "Count"/) }) }
    ])
    // The pictures are followed too, and either would end the model's run if it failed.
    yield* watchedAgent(Effect.raceFirst(agent, follow), () => Effect.void)
    return told.includes("counted") ? undefined : `told ${told}`
  }).pipe(pages({
    "start.example/": html(
      "One",
      `<button onclick="window.open('/window')">Sign in</button> <button onclick="out.textContent = 'counted'">Count</button><p id="out"></p>`
    ),
    "start.example/window": html("Window", `<button onclick="window.close()">Allow</button>`)
  })),
  "a model whose only tab crashes": Effect.gen(function*() {
    yield* Page.goto(start)
    const seen = yield* Effect.gen(function*() {
      yield* Effect.ignore(Page.send("Page.crash")).pipe(Effect.timeoutOption("2 seconds"))
      const isOver = (open: ReadonlyArray<unknown>) => open.length === 0
      yield* Browser.pages.pipe(Effect.repeat({ until: isOver, schedule: Schedule.spaced("50 millis") }))
      return answers(yield* played([{ tool: "goto", params: () => ({ url: "https://start.example/two" }) }]))
    }).pipe(Effect.provide(BrowserTools.layer))
    return is(seen, ["Two (https://start.example/two)\nFine"])
  }).pipe(pages({ "start.example/": html("One", ""), "start.example/two": html("Two", "Fine") })),
  "every tool answers": Effect.gen(function*() {
    yield* Page.goto(start)
    const seen = answers(
      yield* played([
        { tool: "look", params: () => ({}) },
        { tool: "type", params: () => ({ text: "abc" }) },
        { tool: "hover", params: () => ({ on: { x: 30, y: 30 } }) },
        { tool: "drag", params: () => ({ from: { x: 10, y: 10 }, to: { x: 50, y: 50 } }) },
        { tool: "goto", params: () => ({ url: "https://start.example/two" }) },
        { tool: "back", params: () => ({}) },
        { tool: "click", params: () => ({ on: "e999" }) },
        { tool: "switch_tab", params: () => ({ tab: "7" }) },
        { tool: "goto", params: () => ({ url: "nonsense" }) },
        { tool: "wait", params: () => ({ until: "changed", seconds: 0.3 }) }
      ]).pipe(Effect.provide(BrowserTools.layer))
    )
    return is(seen.map((text) => text.split("\n")[0]!.replace(/\[e\d+ /, "[ref ")), [
      "One (https://start.example/)",
      `+ [ref textbox "Word" = "abc"]`,
      "Nothing changed on the page.",
      "Nothing changed on the page.",
      "Two (https://start.example/two)",
      "One (https://start.example/)",
      `Couldn't click e999: nothing matches e999.`,
      "There is no tab 7.",
      `"nonsense" is no web address. Begin it with https://.`,
      "Not changed after 0.3 seconds."
    ])
  }).pipe(
    pages({
      "start.example/": html("One", `<label>Word <input autofocus></label>`),
      "start.example/two": html("Two", "")
    })
  ),
  "captions": Effect.gen(function*() {
    const prompts: Array<string> = []
    const said: Array<string> = []
    const model = Layer.effect(
      LanguageModel.LanguageModel,
      LanguageModel.make({
        generateText: ({ prompt }) =>
          Effect.sync(() => {
            const parts = prompt.content.flatMap((message) =>
              message.role === "system"
                ? [message.content]
                : message.role === "user"
                ? message.content.map((part) => part.type === "text" ? part.text : part.type)
                : []
            )
            prompts.push(parts.join(" / "))
            return [{ type: "text" as const, text: `caption ${prompts.length}` }]
          }),
        streamText: () => Stream.empty
      })
    )
    yield* Page.goto("https://start.example/").pipe(Effect.provideService(Page.Ready, Effect.void))
    yield* narrate.pipe(
      Effect.provide(model),
      Effect.timeoutOption("10500 millis"),
      Effect.provideService(Console.Console, { ...globalThis.console, log: (line: string) => said.push(line) } as never)
    )
    return is([prompts, said], [[
      "Write a one-line caption of what just happened. / Clock (https://start.example/)\n\"Time\" changed from \"0\" to \"4\", in 4 steps / file"
    ], ["caption 1"]])
  }).pipe(
    pages({
      "start.example/": html(
        "Clock",
        `<p>Time <b id="t">0</b></p><script>const i = setInterval(() => { if (+t.textContent < 4) t.textContent = +t.textContent + 1; else clearInterval(i) }, 700)</script>`
      )
    })
  ),
  "moments of another rhythm": Effect.gen(function*() {
    yield* Page.goto("https://start.example/").pipe(Effect.provideService(Page.Ready, Effect.void))
    const [first] = yield* moments.pipe(Stream.take(1), Stream.runCollect)
    return is([first!.title, first!.changes.length, first!.changes[0]?.times, first!.screenshot.data[0]], [
      "Clock",
      1,
      20,
      0xff
    ])
  }).pipe(
    pages({
      "start.example/": html(
        "Clock",
        `<b id="t">0</b><script>setInterval(() => { t.textContent = +t.textContent + 1 }, 60)</script>`
      )
    })
  ),
  "a pause between two moments": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    const seen = yield* Moment.every("300 millis").pipe(
      Stream.take(2),
      Stream.runCollect,
      Effect.timeoutOption("1500 millis")
    )
    return seen._tag === "None"
      ? undefined
      : `a page that did nothing gave ${JSON.stringify(seen.value.map(({ changes }) => changes))}`
  }).pipe(pages({ "start.example/": html("Still", "nothing") }))
}
await runAll(checks)
void Schema
void NodeServices
void Chromium
