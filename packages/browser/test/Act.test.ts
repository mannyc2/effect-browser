/** Act: the turns that acts take, the guards around them, and the words for them. */
import { assert, describe, it } from "@effect/vitest"
import * as Act from "effect-browser/Act"
import * as BrowserTools from "effect-browser/BrowserTools"
import * as Locator from "effect-browser/Locator"
import * as Page from "effect-browser/Page"
import type * as PageError from "effect-browser/PageError"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Chat from "effect/ai/Chat"
import * as McpProtocol from "effect/ai/McpProtocol"
import * as McpServer from "effect/ai/McpServer"
import * as McpTest from "effect/ai/McpTest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { play } from "./model.ts"

const site = TestBrowser.layer({
  "https://a.example": `<title>A</title><button>One</button><button>Two</button><label>Name <input></label>
    <label>Pin <input type="password"></label>`,
  "https://a.example/b": `<title>B</title><button>One</button>`
})
const one = Page.click(Locator.text("One"))
const two = Page.click(Locator.text("Two"))

/** A test's notes, in the order they were made. */
const notes = () => {
  const log: Array<string> = []
  return { log, note: (line: string) => Effect.asVoid(Effect.sync(() => log.push(line))) }
}

describe("turns", () => {
  it.live("go in the order asked, however slow a guard is, and a later read waits for them", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const { log, note } = notes()
      const isSlowForOne = Act.guard(Effect.fnUntraced(function*(act) {
        if (act._tag !== "Click" || act.element.name !== "One") return
        yield* note(`guard reads ${yield* Page.title}`)
        yield* Effect.sleep("30 millis")
      }))
      const noted = Act.transform((perform, act) => Effect.andThen(perform, note(Act.format(act))))
      const read = Effect.andThen(Page.title, note("read"))
      yield* Effect.all([one, two, Page.press("Tab"), read], { concurrency: 4 }).pipe(isSlowForOne, noted)
      assert.deepStrictEqual(log, ["guard reads A", `click "One"`, `click "Two"`, "press Tab", "read"])
    }).pipe(Effect.provide(site)))

  it.live("wait in every tab while a person acts, but not the person's own acts, nor reads", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const { log, note } = notes()
      const begun = yield* Deferred.make<void>()
      const done = yield* Deferred.make<void>()
      const fork = Effect.forkChild({ startImmediately: true })
      const person = yield* Effect.gen(function*() {
        yield* Deferred.succeed(begun, undefined)
        yield* Effect.andThen(one, note("person acts"))
        yield* Deferred.await(done)
        yield* note("person is done")
      }).pipe(Act.pauseUntil, fork)
      yield* Deferred.await(begun)
      const other = yield* Page.goto("https://a.example/b").pipe(
        Effect.andThen(note("another tab acts")),
        Effect.provide(Page.layer),
        fork
      )
      const same = yield* fork(Effect.andThen(two, note("the program acts")))
      yield* Effect.sleep("30 millis")
      yield* note(`read ${yield* Page.title}`)
      yield* Deferred.succeed(done, undefined)
      yield* Fiber.joinAll([person, other, same])
      assert.deepStrictEqual(Array.take(log, 3), ["person acts", "read A", "person is done"])
      assert.sameMembers(Array.drop(log, 3), ["the program acts", "another tab acts"])
    }).pipe(Effect.provide(site)))
})

describe("a pause", () => {
  const fork = Effect.forkChild({ startImmediately: true })
  it.effect("may be inside another one", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      yield* Act.pauseUntil(Effect.andThen(one, Act.pauseUntil(two)))
      yield* one
      assert.deepStrictEqual(Array.drop(yield* TestBrowser.acts, 1), [`click "One"`, `click "Two"`, `click "One"`])
    }).pipe(Effect.provide(site)))

  it.live("may have an act and the question about it in it", () =>
    Effect.gen(function*() {
      const { log, note } = notes()
      const asked = Act.transform((perform, act) =>
        Act.pauseUntil(Effect.andThen(note(`may I ${Act.format(act)}?`), perform))
      )
      yield* Effect.andThen(Page.goto("https://a.example"), one).pipe(asked, Effect.timeout("2 seconds"))
      yield* two
      assert.deepStrictEqual(log, ["may I go to https://a.example?", `may I click "One"?`])
      assert.deepStrictEqual(Array.drop(yield* TestBrowser.acts, 1), [`click "One"`, `click "Two"`])
    }).pipe(Effect.provide(site)))

  it.live("may be a guard's, in several tabs at once, before the act that it is for", () =>
    Effect.gen(function*() {
      const { log, note } = notes()
      const asking = (tab: string) =>
        Act.guard((act) =>
          act._tag === "Click"
            ? Act.pauseUntil(
              note(`${tab} asks`).pipe(
                Effect.andThen(two),
                Effect.andThen(Effect.sleep("20 millis")),
                Effect.andThen(note(`${tab} knows`))
              )
            )
            : Effect.void
        )
      const inTab = (tab: string) =>
        Page.goto("https://a.example").pipe(
          Effect.andThen(Effect.all([one, Page.press("Tab")], { concurrency: 2 })),
          Effect.andThen(Page.title),
          asking(tab),
          Effect.provide(Page.layer)
        )
      yield* Effect.all([inTab("first"), inTab("second")], { concurrency: 2 })
      assert.sameMembers(log, ["first asks", "first knows", "second asks", "second knows"])
      // One is done with its person before the other one asks.
      assert.sameMembers(Array.map(Array.take(log, 2), (line) => String.split(line, " ")[1]), ["asks", "knows"])
      const acts = Array.filter(yield* TestBrowser.acts, (act) => !String.startsWith("go to")(act))
      assert.deepStrictEqual(Array.take(acts, 1), [`click "Two"`])
      assert.sameMembers(acts, Array.flatten(Array.replicate([`click "Two"`, `click "One"`, "press Tab"], 2)))
    }).pipe(Effect.provide(site)))

  it.live("comes before the acts that wait for their turn, and can be given up while it waits itself", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const { log, note } = notes()
      const noted = Act.transform((perform, act) => Effect.andThen(perform, note(Act.format(act))))
      const begun = yield* Deferred.make<void>()
      const go = yield* Deferred.make<void>()
      const slow = Act.guard(() => Effect.andThen(Deferred.succeed(begun, undefined), Deferred.await(go)))
      const first = yield* fork(one.pipe(slow, noted))
      const second = yield* fork(two.pipe(noted))
      yield* Deferred.await(begun)
      const given = yield* Effect.timeoutOption(Act.pauseUntil(note("never")), "20 millis")
      assert.isTrue(Option.isNone(given))
      const pause = yield* fork(Act.pauseUntil(note("pause")))
      yield* Deferred.succeed(go, undefined)
      yield* Fiber.joinAll([first, second, pause])
      assert.deepStrictEqual(log, [`click "One"`, "pause", `click "Two"`])
    }).pipe(Effect.provide(site)))

  it.live("that a guard gives up leaves the act to it", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const impatient = Act.guard(() =>
        Effect.andThen(Effect.timeoutOption(Act.pauseUntil(Effect.never), "20 millis"), two)
      )
      yield* one.pipe(impatient)
      yield* one
      assert.deepStrictEqual(Array.drop(yield* TestBrowser.acts, 1), [`click "Two"`, `click "One"`, `click "One"`])
    }).pipe(Effect.provide(site)))
})

describe("what a guard does itself", () => {
  const fork = Effect.forkChild({ startImmediately: true })
  /** What clicks do before they are done, where the program at hand does them. */
  const onClick = (first: Effect.Effect<unknown, PageError.PageError, Page.Page>) =>
    Act.guard((act) => act._tag === "Click" ? Effect.asVoid(first) : Effect.void)
  const clicks = Effect.map(TestBrowser.acts, Array.filter(String.startsWith("click")))
  const inTab = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Page.goto("https://a.example").pipe(Effect.andThen(effect), Effect.provide(Page.layer))

  it.live("may pause twice at once", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const pause = Act.pauseUntil(Effect.sleep("10 millis"))
      yield* one.pipe(onClick(Effect.all([pause, pause], { concurrency: 2 })), Effect.timeout("2 seconds"))
      assert.deepStrictEqual(yield* clicks, [`click "One"`])
    }).pipe(Effect.provide(site)))

  it.live("may go on after its act, and the tab too", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const scope = yield* Effect.scope
      const begun = yield* Deferred.make<void>()
      const go = yield* Deferred.make<void>()
      const later = Act.pauseUntil(Effect.andThen(Deferred.succeed(begun, undefined), Deferred.await(go)))
      const act = yield* fork(one.pipe(onClick(Effect.forkIn(later, scope, { startImmediately: true }))))
      yield* Deferred.await(begun)
      yield* Deferred.succeed(go, undefined)
      yield* Fiber.join(act)
      yield* Effect.all([two, Act.pauseUntil(one)], { concurrency: 1 }).pipe(Effect.timeout("2 seconds"))
      assert.deepStrictEqual(yield* clicks, [`click "One"`, `click "Two"`, `click "One"`])
    }).pipe(Effect.scoped, Effect.provide(site)))

  it.live("may read the tab whose act it pauses", () =>
    inTab(Effect.gen(function*() {
      const other = yield* Page.Page
      const there = Effect.provideService(two, Page.Page, other)
      const asking = Act.pauseUntil(Effect.provideService(Page.title, Page.Page, other))
      yield* inTab(one.pipe(onClick(there), onClick(asking))).pipe(Effect.timeout("2 seconds"))
      assert.deepStrictEqual(yield* clicks, [`click "Two"`, `click "One"`])
    })).pipe(Effect.provide(site)))

  it.live("waits for whoever holds the browser, though it gave up its own pause", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const { log, note } = notes()
      const paused = yield* Deferred.make<void>()
      const givesUp = Effect.timeoutOption(Act.pauseUntil(Effect.never), "20 millis")
      const guard = onClick(Effect.andThen(Deferred.succeed(paused, undefined), givesUp))
      const act = yield* fork(Effect.andThen(one.pipe(guard), note("act")))
      yield* Deferred.await(paused)
      yield* Act.pauseUntil(Effect.andThen(Effect.sleep("60 millis"), note("person")))
      yield* Fiber.join(act)
      assert.deepStrictEqual(log, ["person", "act"])
    }).pipe(Effect.provide(site)))

  it.live("goes one act after the other", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const { log, note } = notes()
      const slow = (name: string) =>
        Act.transform((perform) =>
          note(`${name} begins`).pipe(
            Effect.andThen(Effect.sleep("10 millis")),
            Effect.andThen(perform),
            Effect.andThen(note(`${name} ends`))
          )
        )
      const both = Effect.all([two.pipe(slow("first")), one.pipe(slow("second"))], { concurrency: 2 })
      yield* one.pipe(onClick(both))
      assert.deepStrictEqual(log, ["first begins", "first ends", "second begins", "second ends"])
    }).pipe(Effect.provide(site)))

  it.live("may be done in a tab whose own guard acts in this one", () =>
    inTab(Effect.gen(function*() {
      const first = yield* Page.Page
      yield* inTab(Effect.gen(function*() {
        const second = yield* Page.Page
        const both = yield* Deferred.make<void>()
        let guards = 0
        /** Acts in the other tab once both guards are asked. */
        const crossing = (other: typeof first) =>
          onClick(Effect.gen(function*() {
            if (++guards === 2) yield* Deferred.succeed(both, undefined)
            yield* Deferred.await(both)
            yield* Effect.provideService(two, Page.Page, other)
          }))
        yield* Effect.all([
          one.pipe(crossing(second), Effect.provideService(Page.Page, first)),
          one.pipe(crossing(first), Effect.provideService(Page.Page, second))
        ], { concurrency: 2 }).pipe(Effect.timeout("2 seconds"))
      }))
      assert.sameMembers(yield* clicks, [`click "One"`, `click "One"`, `click "Two"`, `click "Two"`])
    })).pipe(Effect.provide(site)))

  it.live("may be done in a tab whose own guard reads this one", () =>
    inTab(Effect.gen(function*() {
      const first = yield* Page.Page
      yield* inTab(Effect.gen(function*() {
        const second = yield* Page.Page
        const both = yield* Deferred.make<void>()
        const { log, note } = notes()
        /** Reads both tabs once both guards are asked. */
        const reading = Act.guard(() =>
          Effect.gen(function*() {
            yield* note("asked")
            if (log.length === 2) yield* Deferred.succeed(both, undefined)
            yield* Deferred.await(both)
            const titles = yield* Effect.forEach(
              [first, second],
              (tab) => Effect.provideService(Page.title, Page.Page, tab),
              { concurrency: 1 }
            )
            return Array.join(titles, "") === "AA"
          })
        )
        yield* Effect.forEach([first, second], (tab) => one.pipe(reading, Effect.provideService(Page.Page, tab)), {
          concurrency: 2
        }).pipe(Effect.timeout("2 seconds"))
      }))
      assert.deepStrictEqual(yield* clicks, [`click "One"`, `click "One"`])
    })).pipe(Effect.provide(site)))
})

describe("guards", () => {
  it.effect("come one after the other from the inside out, and don't see what they do themselves", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const { log, note } = notes()
      const around = (name: string, first: Effect.Effect<void, PageError.PageError, Page.Page>) =>
        Act.transform((perform, act) =>
          note(`${name} before ${Act.format(act)}`).pipe(
            Effect.andThen(first),
            Effect.andThen(perform),
            Effect.andThen(note(`${name} after ${Act.format(act)}`))
          )
        )
      yield* one.pipe(around("inner", two), around("outer", Effect.void))
      assert.deepStrictEqual(log, [
        `inner before click "One"`,
        `outer before click "Two"`,
        `outer after click "Two"`,
        `outer before click "One"`,
        `outer after click "One"`,
        `inner after click "One"`
      ])
    }).pipe(Effect.provide(site)))

  it.effect("fail an act before it happens, and the failure says which act and why", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const refusals = yield* Effect.forEach(
        [
          Act.guard(one, () => Effect.succeed(false)),
          Act.guard(one, () => Effect.fail("too late in the day")),
          Act.guard(one, () => Effect.die(new TypeError("no such thing"))),
          Act.guard(one, () => Act.refuse("Not here.")),
          Act.transform(one, () => Act.refuse("Not now."))
        ],
        Effect.flip,
        { concurrency: 1 }
      )
      assert.deepStrictEqual(Array.map(refusals, ({ message }) => message), [
        `Couldn't click "One": A guard said no.`,
        `Couldn't click "One": too late in the day`,
        `Couldn't click "One": no such thing`,
        `Couldn't click "One": Not here.`,
        `Couldn't click "One": Not now.`
      ])
      assert.isTrue(
        Array.every(refusals, (error) => error.reason._tag === "Refused" && !error.reachedPage && !error.isRetryable)
      )
      assert.deepStrictEqual(yield* TestBrowser.acts, ["go to https://a.example"])
    }).pipe(Effect.provide(site)))

  const refusing = Act.guard((act) => act._tag === "Click" ? Act.refuse("No clicks.") : Effect.void)
  const agent = (log: (line: string) => void) =>
    Effect.gen(function*() {
      const chat = yield* Chat.empty
      const answer = chat.streamText({ prompt: "Go.", toolkit: BrowserTools.toolkit, maxSteps: 5 })
      yield* Stream.runDrain(answer)
    }).pipe(Effect.provide(play(
      [
        { tool: "goto", params: () => ({ url: "https://a.example" }) },
        { tool: "click", params: () => ({ on: { x: 0, y: 0 } }) }
      ],
      "Done.",
      log
    )))

  it.effect("reach a model's tools, on either side of their layer", () =>
    Effect.gen(function*() {
      const [inside, outside] = [notes().log, notes().log]
      yield* agent((line) => inside.push(line)).pipe(refusing, Effect.provide(BrowserTools.layer))
      yield* agent((line) => outside.push(line)).pipe(Effect.provide(BrowserTools.layer), refusing)
      for (const seen of [inside, outside]) assert.match(seen.at(-1) ?? "", /^<- Couldn't click .*: No clicks\.$/)
    }).pipe(Effect.provide(site)))

  it.effect("reach an MCP client's tools", () =>
    Effect.gen(function*() {
      const client = yield* McpTest.makeClient(McpServer.toolkit(BrowserTools.toolkit), {
        protocols: [McpProtocol.v2025_11_25]
      })
      yield* client.callTool({ name: "goto", arguments: { url: "https://a.example" } })
      const { content, isError } = yield* client.callTool({ name: "click", arguments: { on: { x: 0, y: 0 } } })
      assert.isTrue(isError)
      assert.isTrue(Array.some(content, (part) => part.type === "text" && String.includes(part.text, "No clicks.")))
    }).pipe(Effect.scoped, refusing, Effect.provide(Layer.provideMerge(BrowserTools.layer, site))))
})

const toJson = /*#__PURE__*/ Schema.encodeEffect(
  /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.toCodecJson(Act.Act))
)
it.effect("a secret stays out of words, data and errors", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://a.example")
    const secret = Redacted.make("hunter2")
    const said: Array<string> = []
    const keep = Effect.fnUntraced(function*(act: Act.Act) {
      said.push(Act.format(act), yield* Effect.orDie(toJson(act)))
    })
    yield* Page.fill(Locator.label("Pin"), secret).pipe(Act.guard(keep))
    said.push((yield* Effect.flip(Page.fill(Locator.label("Pine"), secret))).message, yield* Page.text)
    assert.strictEqual(said[0], `fill "Pin" with <redacted>`)
    assert.include(said[1], "<redacted>")
    assert.notInclude(Array.join(said, "\n"), "hunter2")
  }).pipe(Effect.provide(site)))
