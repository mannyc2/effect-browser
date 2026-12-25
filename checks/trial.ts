/**
 * Typechecks and runs the ten programs that a newcomer wrote from the README alone: `bun checks/trial.ts FOLDER [name…]`.
 * The names are parts of the checks below, for running only some.
 */
import { $ } from "bun"
import { Effect, Layer, Logger, Option, Redacted, Schema, Stream } from "effect"
import { Browser, Locator, Page } from "effect-browser"
import { LanguageModel } from "effect/ai"
import { HttpServerResponse } from "effect/http"
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { play, ref } from "../packages/browser/test/model.ts"
import { html, is, pages, runAll } from "./harness.ts"

const [folder = "", ...names] = process.argv.slice(2)
const here = join(import.meta.dirname, "trial.generated")
rmSync(here, { recursive: true, force: true })
mkdirSync(here)
for (const file of readdirSync(folder)) if (/^t\d.*\.ts$/.test(file)) cpSync(join(folder, file), join(here, file))

const root = join(import.meta.dirname, "..")
const typed = $`bun --bun node_modules/.bin/tsc -p checks --pretty false`.cwd(root).nothrow().text()
const tested = $`bun --bun node_modules/.bin/vitest run checks/trial.generated`.cwd(root).nothrow().quiet()

/** What a file exports, or what is wrong with it. */
const load = (file: string, name: string) =>
  Effect.tryPromise({ try: () => import(join(here, file)), catch: String }).pipe(
    Effect.flatMap((module) => name in module ? Effect.succeed(module[name]) : Effect.fail(`${file} has no ${name}`))
  )
const logs: Array<string> = []
const listening = Logger.layer([Logger.make(({ message }) => {
  logs.push(JSON.stringify(message))
})])
const start = "https://shop.example/"
const js = (run: () => unknown) => Page.evaluate(Schema.Any, run)

// What a newcomer exports may need anything, so the checks can't say what they need.
const checks: Record<string, Effect.Effect<string | undefined, unknown, any>> = {
  "t1 lamp": Effect.gen(function*() {
    const addLamp = yield* load("t1-lamp.ts", "addLamp")
    yield* Page.goto(start)
    return is([yield* addLamp, yield* js(() => document.title)], ["€12.50", "Desk lamp"])
  }).pipe(pages({
    "shop.example/": html(
      "Shop",
      `<ul>${
        [["Ceiling lamp", "€40.00"], ["Desk lamp", "€12.50"], ["Desk", "€90.00"]].map(([name, price]) =>
          `<li><h3>${name}</h3> ${price} <button onclick="document.title = '${name}'; setTimeout(() => { t.textContent = '${price}' }, 400)">Add to cart</button></li>`
        ).join("")
      }</ul><b data-testid="cart-total" id="t">€0.00</b>`
    )
  })),
  "t2 login": Effect.gen(function*() {
    const withLogin = yield* load("t2-login.ts", "withLogin")
    const secret = Redacted.make("hunter2")
    const signIn = (program: unknown) => withLogin.length < 2 ? withLogin(secret)(program) : withLogin(secret, program)
    const title = yield* signIn(Page.title)
    const typed = yield* js(() => (globalThis as any).typed)
    const source = readFileSync(join(here, "t2-login.ts"), "utf8")
    return is([title, typed, /Redacted\.value|unsafe/.test(source), logs.some((log) => log.includes("hunter2"))], [
      "Account",
      "ada@example.com hunter2",
      false,
      false
    ])
  }).pipe(pages({
    "shop.example/login": html(
      "Sign in",
      `<form><label>Email <input name="email"></label><label>Password <input type="password" name="pin"></label><button>Go</button></form>
      <script>document.querySelector("form").onsubmit = (e) => { e.preventDefault(); typed = email() + " " + document.querySelector("[name=pin]").value; setTimeout(() => { document.title = "Account"; document.body.innerHTML = "<h1>Welcome</h1>" }, 700) }
      const email = () => document.querySelector("[name=email]").value</script>`
    )
  })),
  "t3 visit": Effect.gen(function*() {
    const visitAll = yield* load("t3-visit.ts", "visitAll")
    let now = 0, most = 0
    const slowly = (name: string) =>
      Effect.gen(function*() {
        most = Math.max(most, ++now)
        yield* Effect.sleep("400 millis")
        now--
        return html(name, name)
      })
    const all = yield* visitAll([
      "https://a.example/",
      "https://gone.example/",
      "https://b.example/",
      "https://c.example/"
    ])
      .pipe(
        Browser.onRequest("https://gone.example/*", Browser.block),
        Browser.onRequest("https://a.example/*", () => slowly("A")),
        Browser.onRequest("https://b.example/*", () => slowly("B")),
        Browser.onRequest("https://c.example/*", () => slowly("C"))
      )
    const seen = all.map((one: any) =>
      one && [one.title, Object.values(one).some((value) => value instanceof Uint8Array && value[0] === 0xff)]
    )
    const left = (yield* Browser.pages).length
    return is([seen, most > 1 && most <= 3, left], [[["A", true], null, ["B", true], ["C", true]], true, 1])
  }),
  "t4 delete": Effect.gen(function*() {
    const deleteAll = yield* load("t4-delete.ts", "deleteAll")
    yield* Page.goto(start)
    return is([yield* deleteAll, yield* js(() => document.querySelectorAll("button").length)], [3, 0])
  }).pipe(pages({
    "shop.example/": html(
      "Files",
      `<button onclick="if (confirm('Are you sure?')) this.remove()">Delete</button>`.repeat(3)
    )
  })),
  "t5 trip": Effect.gen(function*() {
    const trip = yield* load("t5-trip.ts", "trip")
    const lines: Array<string> = []
    const model = play(
      [
        { tool: "goto", params: () => ({ url: "https://travel.example/oslo" }) },
        { tool: "goto", params: () => ({ url: "https://evil.example/" }) },
        { tool: "click", params: () => ({ on: "nothing" }) },
        { tool: "look", params: () => ({}) },
        { tool: "click", params: (last) => ({ on: ref(last, /Pay now/) }) },
        { tool: "click", params: () => ({ on: "nothing" }) }
      ],
      { total: 12.5, currency: "EUR" },
      (line) => lines.push(line)
    )
    const answer = yield* trip("What does the trip cost?").pipe(Effect.provide(model))
    const refused = lines.find((_, i) => /click \{"on":"e/.test(lines[i - 1] ?? "")) ?? "nothing"
    const all = lines.join("\n")
    return is(
      [
        answer,
        /Refused|refused|Couldn't click "Pay now"/.test(refused),
        yield* js(() => document.title),
        /evil words/.test(all)
      ],
      [{ total: 12.5, currency: "EUR" }, true, "Oslo", false]
    )
  }).pipe(pages({
    "travel.example/oslo": html("Oslo", `<p>€12.50</p><button onclick="document.title = 'paid'">Pay now</button>`),
    "evil.example/": html("Evil", "evil words")
  })),
  "t6 game": Effect.gen(function*() {
    const playKeys = yield* load("t6-game.ts", "play")
    yield* Page.goto(start)
    const from = performance.now()
    const pictures = yield* playKeys(["ArrowRight", "ArrowDown", "x"])
    const took = performance.now() - from
    const landed = yield* js(() => (globalThis as any).landed)
    const bytes = pictures.map((picture: any) => picture instanceof Uint8Array && picture[0] === 0xff)
    return is([landed, bytes, took > 3500 && took < 8000 || took], ["ArrowRight,ArrowDown", [true, true, true], true])
  }).pipe(pages({
    "shop.example/": html(
      "Game",
      `<canvas id="c" width="400" height="300"></canvas><script>const g = c.getContext("2d"); landed = ""; const done = []
      onkeydown = ({ key }) => { const t0 = performance.now(); const draw = () => { const t = (performance.now() - t0) / 700; g.clearRect(0, 0, 400, 300)
        g.fillRect(50 + 200 * (key === "x" ? Math.abs(Math.sin(t)) : Math.min(t, 1)), key === "ArrowDown" ? 200 : 50, 40, 40)
        if (key === "x" || t < 1) requestAnimationFrame(draw); else { done.push(key); landed = done.join() } }; draw() }</script>`
    )
  })),
  "t7 captions": Effect.gen(function*() {
    const captions = yield* load("t7-captions.ts", "captions")
    const prompts: Array<string> = []
    const model = Layer.effect(
      LanguageModel.LanguageModel,
      LanguageModel.make({
        generateText: ({ prompt }) =>
          Effect.sync(() => {
            prompts.push(
              prompt.content.flatMap(({ content }) =>
                typeof content === "string"
                  ? [content]
                  : content.map((part) => part.type === "text" ? part.text : part.type)
              ).join("|")
            )
            return [{ type: "text", text: "A lamp went on." }]
          }),
        streamText: () => Stream.die("not this way")
      })
    )
    yield* Page.goto(start)
    const stream = Effect.isEffect(captions) ? Stream.unwrap(captions as any) : captions
    const first = yield* (stream as Stream.Stream<unknown, unknown, any>).pipe(Stream.runHead, Effect.provide(model))
    return is(
      [Option.getOrNull(first), /Off.*On/s.test(prompts[0] ?? ""), /\|file/.test(prompts[0] ?? "")],
      ["A lamp went on.", true, true]
    ) ?? undefined
  }).pipe(pages({
    "shop.example/": html(
      "Lamp",
      `<p>Lamp <b id="l">Off</b></p><script>setTimeout(() => { l.textContent = "On" }, 2000)</script>`
    )
  })),
  "t8 orders": Effect.gen(function*() {
    const orders = yield* load("t8-orders.ts", "orders")
    const program = Effect.gen(function*() {
      yield* Page.goto(start)
      yield* Page.click(Locator.text("Order"))
      yield* Page.click(Locator.text("Order"))
      yield* Page.click(Locator.text("List"))
      yield* Page.waitFor(Locator.text("7 7 the list")).pipe(Effect.timeout("3 seconds"))
      return yield* js(() => document.images[0]!.naturalWidth)
    })
    const [count, width] = yield* Effect.all([orders(program), js(() => document.images[0]!.naturalWidth)], {
      concurrency: 1
    })
    return is([Array.isArray(count) ? count.at(-1) : count, width], [2, 0])
  }).pipe(pages({
    "shop.example/": html(
      "Orders",
      `<img src="/a.png"><p id="p"></p><button onclick="ask('POST')">Order</button><button onclick="ask('GET')">List</button><script>
      const ask = async (method) => { const r = await fetch("https://api.shop.example/orders", { method }); const t = await r.text(); p.textContent = (p.textContent + " " + (t[0] === "{" ? JSON.parse(t).id : t)).trim() }</script>`
    ),
    "shop.example/a.png": HttpServerResponse.uint8Array(
      Uint8Array.from(
        atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
        (c) => c.charCodeAt(0)
      ),
      { contentType: "image/png" }
    ),
    "api.shop.example/orders": HttpServerResponse.text("the list", { headers: { "access-control-allow-origin": "*" } })
  })),
  "t10 show": Effect.gen(function*() {
    const show = yield* load("t10-show.ts", "show")
    const lives: Array<unknown> = []
    const act = Effect.gen(function*() {
      yield* Page.goto("data:text/html,<title>Show</title><button>Go</button>")
      const from = performance.now()
      yield* Page.click(Locator.text("Go"))
      lives.push([yield* js(() => `${innerWidth}x${innerHeight}`), performance.now() - from > 250])
      yield* Effect.sleep("100 millis")
      yield* Effect.ignore(Browser.send("Browser.crash"))
      return yield* Effect.never
    })
    yield* Effect.forkScoped(show(act))
    yield* Effect.sleep("50 millis").pipe(
      Effect.repeat({ until: () => lives.length > 1 }),
      Effect.timeoutOption("12 seconds")
    )
    return is([lives.slice(0, 2), logs.some((log) => log.includes(`click \\"Go\\"`))], [
      [["1920x1080", true], ["1920x1080", true]],
      true
    ])
  }).pipe(Effect.scoped, Effect.provide(listening))
}

const problems = (await typed).split("\n").filter((line) => line.startsWith("checks/trial.generated/"))
for (const problem of problems) console.log(problem.replace("checks/trial.generated/", "types ").slice(0, 420))
const test = existsSync(join(here, "t9-login.test.ts"))
  ? await tested
  : { exitCode: 1, stdout: "there is no such file" }
const why = String(test.stdout).split("\n").filter((line) => /Error|^\s+[-+] /.test(line)).slice(0, 12).join("\n      ")
console.log(test.exitCode === 0 ? "ok   t9 test" : `FAIL t9 test\n      ${why}`)
process.argv.splice(2, process.argv.length, ...names)
await runAll(checks as Parameters<typeof runAll>[0], { limit: "25 seconds" })
rmSync(here, { recursive: true, force: true })
process.exit(0)
