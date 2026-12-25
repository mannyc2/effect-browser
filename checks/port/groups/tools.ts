/**
 * What a model gets done with the browser's tools, and what it is told. The two libraries' tools differ on purpose, so a model
 * is played here by what it wants. Each call goes the way a loop's does, from JSON through the toolkit's handlers.
 */
import { startChrome } from "../chrome.ts"
import type { Asked, Browser, Options, Page, Point } from "../driver.ts"
import type { Site, Test } from "../harness.ts"
import { behaviour, html, left } from "../harness.ts"
import { crasher, running } from "./tabs.ts"

/** What a model has of one call. */
interface Reply {
  readonly said: string
  readonly failed: boolean
  readonly pictures: ReadonlyArray<Uint8Array>
}
type On = string | Point
interface Model {
  readonly look: () => Promise<Reply>
  readonly find: (text: string) => Promise<Reply>
  /** A picture of the tab, or of a part of it. */
  readonly picture: (
    part?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  ) => Promise<Reply>
  readonly click: (on: On) => Promise<Reply>
  readonly fill: (field: string, text: string) => Promise<Reply>
  readonly select: (field: string, option: string) => Promise<Reply>
  readonly press: (keys: string) => Promise<Reply>
  readonly scroll: (by: number, over?: string) => Promise<Reply>
  readonly goto: (url: string) => Promise<Reply>
  readonly back: () => Promise<Reply>
  readonly still: (seconds: number) => Promise<Reply>
  /** Waits until the page says it, and gives the last thing it was told. */
  readonly until: (text: string, seconds: number) => Promise<Reply>
  readonly tabs: () => Promise<Reply>
  /** Goes on in the tab that a list of tabs, or a reply, names so. */
  readonly tab: (name: string) => Promise<Reply>
  /** Any tool, by its own name. */
  readonly call: (tool: string, params: unknown) => Promise<Reply>
  readonly tools: Record<string, any>
}

const strings = (value: unknown): ReadonlyArray<string> => {
  if (typeof value === "string") return [value]
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(strings) : []
}
/** Models on a browser, starting on its first page. */
export const modelOn = async (t: Test, browser: Browser, options: Record<string, unknown> = {}): Promise<Model> => {
  const { BrowserTools, Effect, Layer, Stream } = browser.lib
  const isOld = t.library === "old"
  const { Toolkit }: any = isOld ? browser.lib["ai"] : { Toolkit: undefined }
  const made = isOld ? BrowserTools.make() : BrowserTools
  const toolkit = isOld ? Toolkit.merge(made.toolkit, BrowserTools.Find) : made.toolkit
  const layer = isOld ? made.layer({ browser: browser.raw, follow: options["follow"] }, options) : made.layer
  const context = await browser.run(Layer.build(layer), isOld ? undefined : browser.page)
  const handlers = await browser.run(Effect.provide(
    Effect.gen(function*(): any {
      return yield* toolkit as any
    }),
    context
  ))
  const shown = async (): Promise<ReadonlyArray<Uint8Array>> => {
    const prompt = await browser.run(
      Effect.provide(Effect.flatMap(BrowserTools.Pictures, ({ next }: any) => next), context)
    )
    return prompt.content.flatMap(({ content }: any) =>
      content.filter(({ type }: any) => type === "file").map(({ data }: any) => data)
    )
  }
  const call = async (tool: string, params: unknown, look = false): Promise<Reply> => {
    const last = await browser.run(Effect.provide(
      Effect.map(
        Effect.flatMap(handlers.handle(tool, params), Stream.runCollect),
        (all: Iterable<any>) => [...all].at(-1)
      ),
      context
    ))
    const { encodedResult, isFailure, modelOutput = [] } = last
    const said = strings(encodedResult).join("\n")
    const failed = isFailure || typeof encodedResult?.error === "string"
    const pictures = isOld
      ? look ? await shown() : []
      : modelOutput.filter(({ type }: any) => type === "file").map(({ data }: any) => data)
    return { said, failed, pictures }
  }
  const xy = (on: On) => typeof on === "string" ? undefined : on
  const until: Model["until"] = async (text, seconds) => {
    if (isOld) {
      return call("wait", { selector: "body", frame: null, state: "text", text, timeoutMillis: seconds * 1000 })
    }
    const end = Date.now() + seconds * 1000
    let last = await call("look", {})
    while (!last.said.includes(text) && Date.now() < end) {
      last = await call("wait", { until: "changed", seconds: Math.max(0.1, (end - Date.now()) / 1000) })
    }
    return last
  }
  const act = (kind: string, more: Record<string, unknown>) => call("act", { actions: [{ kind, ...more }] })
  return isOld
    ? {
      look: () => call("observe", {}),
      find: (text) => call("find", { text }),
      picture: (part) => part === undefined ? call("observe", {}, true) : call("zoom", part, true),
      click: (on) => xy(on) ? call("click_at", { ...xy(on), double: null, button: null }) : act("click", { ref: on }),
      fill: (ref, value) => act("fill", { ref, value }),
      select: (ref, value) => act("select", { ref, value }),
      press: (keys) => call("press_keys", { keys }),
      scroll: (deltaY, over) => call("scroll", { ref: over ?? null, deltaX: 0, deltaY }),
      goto: (url) => call("navigate", { url }),
      back: () => call("back", {}),
      still: (seconds) => call("wait_still", { seconds }),
      until,
      tabs: () => call("observe", {}),
      tab: (ref) => call("select_tab", { ref }),
      call,
      tools: toolkit.tools
    }
    : {
      look: () => call("look", {}),
      find: (text) => call("find", { text }),
      picture: (part) => call("screenshot", part === undefined ? {} : { part }),
      click: (on) => call("click", { on }),
      fill: (field, text) => call("fill", { field, text }),
      select: (field, option) => call("select", { field, option }),
      press: (keys) => call("press", { keys }),
      scroll: (by, over) => call("scroll", over === undefined ? { by } : { by, over }),
      goto: (url) => call("goto", { url }),
      back: () => call("back", {}),
      still: (seconds) => call("wait", { until: "still", seconds }),
      until,
      tabs: () => call("tabs", {}),
      tab: (tab) => call("switch_tab", { tab }),
      call,
      tools: toolkit.tools
    }
}
/** The ref that a model reads of a control, as `[e5 button "Send"]` or `button "Send" [ref=e5]`. */
export const refIn = (said: string, control: string): string => {
  const name = control.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const found = new RegExp(`\\[(e\\d+) ${name}`).exec(said) ?? new RegExp(`${name} \\[ref=(e\\d+)`).exec(said)
  if (found === null) throw new Error(`no ref of ${control} in:\n${said}`)
  return found[1]!
}
/** What names the tab at this address, in a list of tabs as a model reads it. */
const tabIn = (said: string, path: string): string => {
  const lines = said.split("\n")
  const at = lines.findIndex((line) => line === path || line.includes(`${path})`))
  const [, name] = /^(\d+)\./.exec(lines[at] ?? "") ?? /^(tab\d+)$/.exec(lines[at - 1] ?? "") ?? []
  if (name === undefined) throw new Error(`no tab at ${path} in:\n${said}`)
  return name
}
const outcome = (page: Page) => page.evaluate(() => document.querySelector("#outcome")?.textContent ?? "")
const sizeOf = (jpeg: Uint8Array): readonly [width: number, height: number] => {
  for (let i = 2; i < jpeg.length; i += 2 + jpeg[i + 2]! * 256 + jpeg[i + 3]!) {
    if (jpeg[i + 1]! >= 0xc0 && jpeg[i + 1]! <= 0xc3) {
      return [jpeg[i + 7]! * 256 + jpeg[i + 8]!, jpeg[i + 5]! * 256 + jpeg[i + 6]!]
    }
  }
  return [0, 0]
}

const order = html(
  `<nav aria-label="Main"><a href="/next">Next page</a> <a href="/next" target="_blank">Open in a new tab</a></nav>
<main><h1>Place an order</h1><label>Amount <input id="amount" value="10"></label>
<label>Coin <select id="coin"><option value="btc">Bitcoin</option><option value="eth">Ethereum</option><option value="sol">Solana</option></select></label>
<button onclick="outcome.textContent = 'Ordered ' + amount.value + ' ' + coin.value">Submit</button>
<button onclick="outcome.textContent = confirm('Cancel the order?') ? 'Cancelled' : 'Kept'">Cancel</button>
<button onclick="setTimeout(() => (outcome.textContent = 'Shipped'), 1500)">Ship later</button>
<p id="outcome">Not ordered</p><div style="height:3000px"></div><p>Terms of the shop</p></main>`
)
const next = html(`<h1>The next page</h1><button>Continue</button>`, "Next")
const slots = html(
  `<canvas id="game" width="600" height="400"></canvas><script>
  const g = game.getContext("2d"); window.spins = 0; let until = 0
  const draw = (now) => {
    const isOn = now < until
    g.fillStyle = "#222"; g.fillRect(0, 0, 600, 400)
    g.fillStyle = isOn ? (Math.floor(now / 80) % 2 ? "#f00" : "#00f") : "#eee"; g.fillRect(50, 60, 490, 180)
    g.fillStyle = "#c33"; g.fillRect(225, 290, 150, 60)
    if (isOn) requestAnimationFrame(draw); else if (until > 0) { until = 0; window.stoppedAt = performance.now(); window.spins++ }
  }
  game.onclick = ({ offsetX: x, offsetY: y }) => { if (until === 0 && x > 225 && x < 375 && y > 290 && y < 350) { until = performance.now() + 1500; requestAnimationFrame(draw) } }
  draw(0)
</script>`,
  "Reels"
)
const at = (
  t: Test,
  path: string,
  use: (model: Model, page: Page, browser: Browser, site: Site) => Promise<void>,
  options: Options = {},
  more: Parameters<Test["site"]>[0] = {}
) =>
  t.on(
    { "/": path === "/" ? order : slots, "/next": next, ...more },
    async (page, browser, site) => use(await modelOn(t, browser), page, browser, site),
    options
  )

export default [
  behaviour(
    "tools.order",
    "A model reads the page, fills in a form, chooses and presses a button, and is told what that changed",
    ["G1"],
    ["BrowserTools.test.ts:52", "PageControl.test.ts:78"],
    async (t) => {
      await at(t, "/", async (model, page) => {
        const { said } = await model.look()
        for (const words of ["Place an order", "Amount", "Coin", "Submit", "Not ordered"]) {
          t.ok(said.includes(words), `it reads "${words}" in ${said}`)
        }
        const filled = await model.fill(refIn(said, `textbox "Amount"`), "25")
        const chosen = await model.select(refIn(said, `combobox "Coin"`), "Ethereum")
        const pressed = await model.click(refIn(said, `button "Submit"`))
        t.is([filled.failed, chosen.failed, pressed.failed], [false, false, false], "failures")
        t.is(await outcome(page), "Ordered 25 eth")
        t.ok(pressed.said.includes("Ordered 25 eth"), `it is told: ${pressed.said}`)
      })
    }
  ),
  behaviour(
    "tools.order-at-once",
    "Acts that a model asks for in one go are done one after the other, in its order",
    ["G1"],
    ["BrowserTools.test.ts:52", "PageControl.test.ts:78"],
    async (t) => {
      await at(t, "/", async (model, page) => {
        const { said } = await model.look()
        const [amount, coin, submit] = [
          refIn(said, `textbox "Amount"`),
          refIn(said, `combobox "Coin"`),
          refIn(said, `button "Submit"`)
        ]
        await Promise.all([model.fill(amount, "25"), model.select(coin, "Solana"), model.click(submit)])
        t.is(await outcome(page), "Ordered 25 sol")
      })
    }
  ),
  behaviour(
    "tools.stops-at-failure",
    "Of the acts that a model asks for in one go, those after one that failed aren't done",
    ["G1"],
    ["PageControl.test.ts:150"],
    async (t) => {
      await at(t, "/", async (model, page) => {
        const submit = refIn((await model.look()).said, `button "Submit"`)
        // The old library has a tool for several acts. With this one, a model calls several tools in one turn.
        if (t.library === "old") {
          await model.call("act", {
            actions: [{ kind: "fill", ref: "e9999", value: "25" }, { kind: "click", ref: submit }]
          })
        } else await Promise.all([model.fill("e9999", "25"), model.click(submit)])
        t.is(await outcome(page), "Not ordered")
      })
    }
  ),
  behaviour(
    "tools.short-answer",
    "An act's answer has what it changed, and not the whole of a long page again",
    ["G1"],
    ["PageControl.test.ts:110"],
    async (t) => {
      const long = Array.from({ length: 300 }, (_, i) => `<p>Paragraph number ${i} of the terms</p>`).join("")
      await t.on(
        html(
          `<button onclick="outcome.textContent='Ordered'">Submit</button><p id="outcome">Not ordered</p><div>${long}</div>`
        ),
        async (_, browser) => {
          const model = await modelOn(t, browser, { changes: true })
          const { said } = await model.look()
          t.ok(said.includes("Paragraph number 3 "), "it read the page")
          const pressed = await model.click(refIn(said, `button "Submit"`))
          t.ok(pressed.said.includes("Ordered"), `what changed: ${pressed.said}`)
          t.ok(!pressed.said.includes("Paragraph number 3 "), "and not what didn't")
        }
      )
    }
  ),
  behaviour(
    "tools.choices",
    "A model can learn what a list offers before it chooses, or when it chose what isn't there",
    ["G1"],
    ["PageControl.test.ts:78", "PageControl.test.ts:283"],
    async (t) => {
      await at(t, "/", async (model, page) => {
        const { said } = await model.look()
        const coin = refIn(said, `combobox "Coin"`)
        const wrong = await model.select(coin, "Dogecoin")
        t.ok(wrong.failed, `it is told that there is none: ${wrong.said}`)
        t.ok(
          ["Bitcoin", "Ethereum", "Solana"].every((one) => said.includes(one) || wrong.said.includes(one)),
          `what there is: ${said}\n${wrong.said}`
        )
        t.is((await model.select(coin, "Solana")).failed, false)
        t.is(await page.evaluate(() => (document.querySelector("#coin") as any).value), "sol")
      })
    }
  ),
  behaviour(
    "tools.find",
    "A model finds the lines that say something in the whole page, out of view too, with refs to act on",
    ["G1"],
    ["PageControl.test.ts:139"],
    async (t) => {
      await at(t, "/", async (model, page) => {
        const ship = await model.find("SHIP")
        t.ok(!ship.said.includes("Amount"), `only those lines: ${ship.said}`)
        t.is((await model.click(refIn(ship.said, `button "Ship later"`))).failed, false)
        t.ok((await model.find("terms of")).said.includes("Terms of the shop"), "what is far down")
        await t.until(async () => await outcome(page) === "Shipped", "it was pressed")
      })
    }
  ),
  behaviour(
    "tools.wrong-ref",
    "A model that names what is on the page no more is told so, and nothing is pressed",
    ["G1"],
    ["PageControl.test.ts:150"],
    async (t) => {
      await at(t, "/", async (model, page) => {
        const submit = refIn((await model.look()).said, `button "Submit"`)
        const never = await model.click("e9999")
        t.ok(never.failed && never.said.length > 10, `told: ${never.said}`)
        await page.evaluate(() => {
          const button = [...document.querySelectorAll("button")].find((one) => one.textContent === "Submit")!
          button.replaceWith(
            Object.assign(document.createElement("button"), {
              textContent: "Delete",
              onclick: () => (document.querySelector("#outcome")!.textContent = "Deleted")
            })
          )
        })
        const gone = await model.click(submit)
        t.ok(gone.failed, `told: ${gone.said}`)
        t.is(await outcome(page), "Not ordered")
      })
    }
  ),
  behaviour(
    "tools.covered",
    "A model that presses what something covers is told what lies over it, and nothing is pressed",
    ["G1"],
    ["PageControl.test.ts:150"],
    async (t) => {
      await t.on(
        html(`<button onclick="outcome.textContent='Ordered'">Submit</button><p id="outcome">Not ordered</p>
      <div id="cookies" role="dialog" aria-label="Cookies" style="position:fixed;inset:0;background:#fff">We use cookies <button onclick="cookies.remove()">Accept</button></div>`),
        async (page, browser) => {
          const model = await modelOn(t, browser)
          const { said } = await model.look()
          const covered = await model.click(refIn((await model.find("Submit")).said, `button "Submit"`))
          t.ok(covered.failed && /cookies/i.test(covered.said), `told: ${covered.said}`)
          t.is(await outcome(page), "Not ordered")
          await model.click(refIn(said, `button "Accept"`))
          t.is((await model.click(refIn((await model.find("Submit")).said, `button "Submit"`))).failed, false)
          t.is(await outcome(page), "Ordered")
        }
      )
    }
  ),
  behaviour("tools.refused", "A model is told why a guard refused its act, which never reached the page", ["G1"], [
    "PageControl.test.ts:254"
  ], async (t) => {
    const asked: Array<Asked> = []
    await at(t, "/", async (model, page) => {
      const { said } = await model.look()
      t.is((await model.fill(refIn(said, `textbox "Amount"`), "25")).failed, false)
      const refused = await model.click(refIn(said, `button "Submit"`))
      t.ok(refused.failed && refused.said.includes("not while the shop is shut"), `told: ${refused.said}`)
      t.is(await outcome(page), "Not ordered")
      t.is(asked.filter(({ kind }) => kind !== "goto").map(({ kind, name }) => [kind, name]), [["fill", "Amount"], [
        "click",
        "Submit"
      ]])
    }, {
      guard: (one) => {
        asked.push(one)
        return Promise.resolve(one.name === "Submit" ? "not while the shop is shut" : true)
      }
    })
  }),
  behaviour(
    "tools.taken-over",
    "While a person has the browser no tool reaches the page, and afterwards they do again",
    ["G1"],
    ["PageControl.test.ts:174"],
    async (t) => {
      await at(t, "/", async (model, page, browser) => {
        const { said } = await model.look()
        const submit = refIn(said, `button "Submit"`)
        let meanwhile: Promise<Reply> | undefined
        await browser.suspended(async () => {
          meanwhile = model.fill(refIn(said, `textbox "Amount"`), "99")
          await Promise.race([meanwhile, t.sleep(1500)])
          t.is(
            await page.evaluate(() => (document.querySelector("#amount") as any).value),
            "10",
            "the page saw nothing"
          )
        })
        const { failed } = await meanwhile!
        t.is(
          await page.evaluate(() => (document.querySelector("#amount") as any).value),
          failed ? "10" : "99",
          "what it was told is so"
        )
        t.is((await model.click(submit)).failed, false)
        t.ok((await outcome(page)).startsWith("Ordered"), "it goes on")
      })
    }
  ),
  behaviour(
    "tools.dialog",
    "A model is told that its click opened a dialog, what that said and how it was answered",
    ["G1"],
    ["PageControl.test.ts:237"],
    async (t) => {
      await at(t, "/", async (model, page) => {
        const pressed = await model.click(refIn((await model.look()).said, `button "Cancel"`))
        t.is(await outcome(page), "Kept", "nobody said yes")
        t.ok(pressed.said.includes("Cancel the order?"), `told: ${pressed.said}`)
      })
    }
  ),
  behaviour(
    "tools.follows-link",
    "A model that follows a link is told what the new page shows, though the page takes a second to come",
    ["G1"],
    ["PageControl.test.ts:338"],
    async (t) => {
      await at(
        t,
        "/",
        async (model, page, _, site) => {
          const followed = await model.click(refIn((await model.look()).said, `link "Next page"`))
          t.ok(followed.said.includes("The next page") && followed.said.includes("Continue"), `told: ${followed.said}`)
          t.is(await page.url(), `${site.origin}/next`)
        },
        {},
        {
          "/next": async (_, response) => {
            await t.sleep(1000)
            response.writeHead(200, { "content-type": "text/html" }).end(next)
          }
        }
      )
    }
  ),
  behaviour("tools.goto-and-back", "A model goes to an address and back, and is told what shows each time", ["G1"], [
    "PageControl.test.ts:338",
    "BrowserTools.test.ts:158"
  ], async (t) => {
    await at(t, "/", async (model, page, _, site) => {
      const went = await model.goto(`${site.origin}/next`)
      t.ok(!went.failed && went.said.includes("The next page"), `told: ${went.said}`)
      await model.back()
      t.ok((await model.look()).said.includes("Place an order"), "back again")
      t.is(await page.url(), `${site.origin}/`)
    })
  }),
  behaviour("tools.only-web", "A model can't open files of the computer, and is told so", ["G1"], [
    "PageControl.test.ts:338"
  ], async (t) => {
    await at(t, "/", async (model, page, _, site) => {
      for (
        const url of ["file:///etc/passwd", "FILE:///etc/passwd", "view-source:file:///etc/passwd", "chrome://version"]
      ) {
        const refused = await model.goto(url)
        t.ok(refused.failed && refused.said.length > 5, `${url}: ${refused.said}`)
      }
      t.is(await page.url(), `${site.origin}/`)
    })
  }),
  behaviour("tools.failed-page", "A model that goes where nobody answers is told that it failed", ["G1"], [
    "PageControl.test.ts:338"
  ], async (t) => {
    await at(t, "/", async (model) => {
      const refused = await model.goto("http://127.0.0.1:9/")
      t.ok(refused.failed && refused.said.length > 5, `told: ${JSON.stringify(refused)}`)
      t.is((await model.look()).failed, false, "and it can go on")
    })
  }),
  behaviour(
    "tools.press",
    "A model presses keys where the cursor is",
    ["G1"],
    ["PageControl.test.ts:338"],
    async (t) => {
      await t.on(
        html(
          `<form onsubmit="event.preventDefault(); outcome.textContent='Searched ' + q.value"><label>Search <input id="q"></label></form><p id="outcome">Nothing</p>`
        ),
        async (page, browser) => {
          const model = await modelOn(t, browser)
          await model.fill(refIn((await model.look()).said, `textbox "Search"`), "shirts")
          const pressed = await model.press("Enter")
          t.ok(!pressed.failed, pressed.said)
          t.is(await outcome(page), "Searched shirts")
        }
      )
    }
  ),
  behaviour("tools.nulls", "A `null` for what a model leaves out counts as left out, as models send it", ["G1"], [
    "BrowserTools.test.ts:89"
  ], async (t) => {
    await at(t, "/", async (model, page) => {
      const wrong: Array<string> = []
      const calls: ReadonlyArray<readonly [string, unknown]> = t.library === "old"
        ? [["scroll", { ref: null, deltaX: 0, deltaY: 200 }], ["click_at", {
          x: 5,
          y: 500,
          double: null,
          button: null
        }], ["wait", { selector: "h1", frame: null, state: "hidden", text: null, timeoutMillis: 300 }]]
        : [["scroll", { by: 200, over: null }], ["screenshot", { part: null }]]
      for (const [tool, params] of calls) {
        await model.call(tool, params).then(
          ({ failed, said }) => failed && wrong.push(`${tool} failed: ${said}`),
          (error) => wrong.push(`${tool} was refused: ${String(error.message).slice(0, 200)}`)
        )
      }
      t.is(wrong, [])
      t.ok(await page.evaluate(() => scrollY) > 0, "it scrolled")
    })
  }),
  behaviour("tools.schemas", "Both kinds of model provider take every tool's parameters", ["G1"], [
    "BrowserTools.test.ts:302"
  ], async (t) => {
    await t.open({}, async (browser) => {
      const model = await modelOn(t, browser)
      const ai: any = t.library === "old" ? browser.lib["ai"] : { ...await import("effect/ai") }
      const wrong: Array<string> = []
      for (const [name, tool] of Object.entries(model.tools)) {
        for (const codec of [ai.OpenAiStructuredOutput.toCodecOpenAI, ai.AnthropicStructuredOutput.toCodecAnthropic]) {
          try {
            codec(tool.parametersSchema)
          } catch (error) {
            wrong.push(`${name}: ${String(error).slice(0, 120)}`)
          }
        }
        // A provider refuses the whole request for one tool whose schema isn't an object.
        const schema = ai.Tool.getJsonSchema(tool)
        if (schema.type !== "object") wrong.push(`${name}: ${JSON.stringify(schema).slice(0, 120)}`)
        if (!tool.description) wrong.push(`${name} has no description`)
      }
      t.is(wrong, [])
    })
  }),
  behaviour(
    "tools.canvas",
    "A model plays a game on a canvas by a point of its picture, waits until it is still, and sees a part of it closer",
    ["G1"],
    ["BrowserTools.test.ts:123"],
    async (t) => {
      await at(t, "/slots", async (model, page) => {
        const whole = await model.picture()
        t.is(whole.pictures.length, 1, "pictures")
        t.is((await model.click({ x: 300, y: 320 })).failed, false)
        const still = await model.still(15)
        const stopped = await page.evaluate(() =>
          (window as any).stoppedAt === undefined ? -1 : performance.now() - (window as any).stoppedAt
        )
        t.ok(!still.failed && stopped >= 0, `told "${still.said}" ${stopped} ms after the reels stopped`)
        t.is(await page.evaluate(() => (window as any).spins), 1, "spins")
        const part = await model.picture({ x: 50, y: 60, width: 200, height: 100 })
        const [width, height] = sizeOf(part.pictures.at(-1)!)
        t.ok(Math.abs(width / height - 2) < 0.1, `the part has the part's shape: ${width}x${height}`)
      })
    }
  ),
  behaviour(
    "tools.fine-screen",
    "A point of its picture gets to the place it shows, on a screen with two pixels to each of the page's",
    ["G1", "D1"],
    ["BrowserTools.test.ts:169", "Page.test.ts:838"],
    async (t) => {
      const chrome = await startChrome(t.chrome, ["--force-device-scale-factor=2"])
      t.after(chrome.close)
      const site = await t.site({
        "/": html(
          `<button style="position:absolute;left:300px;top:200px;width:80px;height:40px" onclick="document.title='Hit'">Press</button>`
        )
      })
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        const model = await modelOn(t, browser)
        const [shown] = sizeOf((await model.picture()).pictures[0]!)
        const scale = shown / await page.evaluate(() => innerWidth)
        await model.click({ x: Math.round(340 * scale), y: Math.round(220 * scale) })
        t.is(await page.title(), "Hit")
      })
    }
  ),
  behaviour(
    "tools.smaller-picture",
    "A point of a picture that shows the tab smaller than it is gets to the place it shows",
    ["G1"],
    ["BrowserTools.test.ts:169"],
    async (t) => {
      const options: Options = t.library === "old"
        ? { old: { deviceScaleFactor: 0.5 } }
        : { viewport: { width: 2560, height: 1440 } }
      const width = t.library === "old" ? 1280 : 2560
      await t.on(slots, async (page, browser) => {
        const model = await modelOn(t, browser, { pixels: "device" })
        const [shown] = sizeOf((await model.picture()).pictures[0]!)
        const scale = shown / width
        t.ok(scale > 0.3 && scale < 0.7, `the picture is ${shown} pixels wide, of ${width}`)
        await model.click({ x: Math.round(300 * scale), y: Math.round(320 * scale) })
        await model.still(15)
        t.is(await page.evaluate(() => (window as any).spins), 1, "spins")
      }, options)
    }
  ),
  behaviour("tools.wait", "A model waits for what comes later, and is told when it came, or that it didn't", ["G1"], [
    "PageControl.test.ts:308"
  ], async (t) => {
    await at(t, "/", async (model) => {
      await model.click(refIn((await model.look()).said, `button "Ship later"`))
      const came = await model.until("Shipped", 8)
      t.ok(came.said.includes("Shipped"), `told: ${came.said}`)
      const never = await model.until("Delivered", 1)
      t.ok(!never.said.includes("Delivered") && /unmet|not changed/i.test(never.said), `told: ${never.said}`)
    })
  }),
  behaviour(
    "tools.tab-opens",
    "A model whose click opens a tab is told so and what it shows, goes on there, and can go back",
    ["G1"],
    ["PageControl.test.ts:362"],
    async (t) => {
      await at(t, "/", async (model, _, browser, site) => {
        const opened = await model.click(refIn((await model.look()).said, `link "Open in a new tab"`))
        t.ok(/opened/i.test(opened.said) && opened.said.includes("The next page"), `told: ${opened.said}`)
        t.ok((await model.look()).said.includes("The next page"), "it is there")
        const all = await browser.pages()
        t.is([all.length, await all.at(-1)!.url()], [2, `${site.origin}/next`])
        const back = await model.tab(tabIn((await model.tabs()).said, `${site.origin}/`))
        t.ok(!back.failed && back.said.includes("Place an order"), `back: ${back.said}`)
        t.ok((await model.look()).said.includes("Place an order"), "and there it is")
        t.ok((await model.tab(t.library === "old" ? "tab9" : "9")).failed, "a tab that isn't there")
      })
    }
  ),
  behaviour("tools.tab-closes", "A model whose tab closes itself goes on in the one that opened it", ["G1"], [
    "Tabs.test.ts:15"
  ], async (t) => {
    await t.on({
      "/": html(`<h1>Shop</h1><a href="/pay" target="_blank" rel="opener">Pay</a><button>Done here</button>`),
      "/pay": html(`<h1>Card</h1><button onclick="setTimeout(() => window.close(), 50)">Confirm</button>`)
    }, async (_, browser) => {
      const model = await modelOn(t, browser)
      const opened = await model.click(refIn((await model.look()).said, `link "Pay"`))
      const closing = await model.click(refIn(opened.said, `button "Confirm"`))
      await t.until(
        async () => (await browser.pages()).length === 1,
        `the tab closed, after a click of which was told: ${JSON.stringify(closing)}`
      )
      const now = await model.look()
      t.ok(!now.failed && now.said.includes("Done here"), `it reads: ${now.said}`)
      t.is((await model.click(refIn(now.said, `button "Done here"`))).failed, false, "and acts there")
      t.ok(!/loading|error|undefined/i.test(closing.said), `of the click it was told: ${closing.said}`)
    })
  }),
  behaviour(
    "tools.crashed-tab",
    "A model goes on with its other tabs, and gets a list of them, after one of them has crashed",
    ["G1"],
    ["Tabs.test.ts:15", "Browser.test.ts:411"],
    async (t) => {
      const site = await t.site({
        "/": html("<h1>Start</h1><button>Go on</button>", "Start"),
        "/doomed": html("<h1>Doomed</h1>", "Doomed")
      })
      const chrome = await running(t)
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        await browser.page.goto(`${site.origin}/`)
        const doomed = await browser.newPage(`${site.other}/doomed`)
        const model = await modelOn(t, browser)
        t.ok((await model.tabs()).said.includes("/doomed"), "both tabs are listed at first")
        const crash = await crasher(t, chrome.endpoint, `${site.other}/doomed`)
        crash()
        await t.fails(doomed.waitFor({ name: "Never" }, { within: 10_000 }))
        const listed = await model.tabs()
        t.ok(!listed.failed && listed.said.includes(`${site.origin}/`), `the list: ${listed.said.slice(0, 300)}`)
        const now = await model.look()
        t.ok(!now.failed && now.said.includes("Go on"), `it reads: ${now.said.slice(0, 300)}`)
        t.is((await model.click(refIn(now.said, `button "Go on"`))).failed, false, "and acts there")
      })
    }
  ),
  behaviour(
    "tools.switch",
    "A model that turns on a switch that the page made itself is told so, and not that nothing changed",
    ["G1", "C1"],
    ["PageControl.test.ts:212", "Corpus.test.ts:19"],
    async (t) => {
      await t.on(
        html(`<h1>Settings</h1><div role="switch" aria-checked="false" aria-label="Wi-Fi" tabindex="0"
          style="width:60px;height:30px;background:#ccc"
          onclick="this.setAttribute('aria-checked', this.getAttribute('aria-checked') !== 'true')"></div>`),
        async (page, browser) => {
          const model = await modelOn(t, browser)
          const about = (said: string) => said.split("\n").filter((line) => line.includes("Wi-Fi")).join("\n")
          const before = (await model.look()).said
          const told = await model.click(refIn(before, `switch "Wi-Fi"`))
          t.is(await page.evaluate(() => document.querySelector("[role=switch]")!.getAttribute("aria-checked")), "true")
          t.ok(!/nothing changed/i.test(told.said), `it was told: ${told.said}`)
          t.ok(about((await model.look()).said) !== about(before), `the switch reads as before: ${about(before)}`)
        }
      )
    }
  ),
  behaviour("tools.tab-names", "What names a tab goes on naming that tab when one before it closes", ["G1"], [
    "Tabs.test.ts:15"
  ], async (t) => {
    const site = await t.site({
      "/a": html("<h1>Page A</h1>", "A"),
      "/b": html("<h1>Page B</h1>", "B"),
      "/c": html("<h1>Page C</h1>", "C"),
      "/": html("<h1>Start</h1>")
    })
    await t.open({}, async (browser) => {
      await browser.page.goto(`${site.origin}/`)
      const a = await browser.newPage(`${site.origin}/a`)
      await browser.newPage(`${site.origin}/b`)
      await browser.newPage(`${site.origin}/c`)
      const model = await modelOn(t, browser)
      const listed = (await model.tabs()).said
      const [start, b, c] = ["/", "/b", "/c"].map((path) => tabIn(listed, site.origin + path))
      await a.close()
      t.ok((await model.tab(start!)).said.includes("Start"), "the first")
      const wrong: Array<string> = []
      for (const [name, tab] of [["Page B", b], ["Page C", c]] as const) {
        const { said } = await model.tab(tab!)
        if (!said.includes(name)) wrong.push(`${tab} named ${name}, and led to: ${said.slice(0, 120)}`)
      }
      t.is(wrong, [])
    })
  }),
  behaviour(
    "tools.page-hangs",
    "A model whose click makes the page hang is told so in time, and that the click may have been done",
    ["G1"],
    ["PageControl.test.ts:212"],
    async (t) => {
      await t.on(
        html(`<button onclick="const end = Date.now() + 60000; while (Date.now() < end) {}">Calculate</button>`),
        async (_, browser) => {
          const model = await modelOn(t, browser)
          const calculate = refIn((await model.look()).said, `button "Calculate"`)
          const told = await Promise.race([model.click(calculate), t.sleep(35_000).then(() => undefined)])
          t.ok(told !== undefined, "it heard nothing for 35 seconds")
          t.ok(told!.failed && /may have/i.test(told!.said), `told: ${told!.said}`)
        }
      )
    },
    { limit: 60_000 }
  ),
  behaviour(
    "tools.silent-server",
    "A model that goes to a page whose server never answers is told so in time",
    ["G1"],
    ["PageControl.test.ts:212"],
    async (t) => {
      const site = await t.site({ "/": html("<h1>Start</h1>"), "/silent": () => {} })
      await t.open({}, async (browser) => {
        await browser.page.goto(`${site.origin}/`)
        const model = await modelOn(t, browser)
        const told = await Promise.race([
          model.goto(`${site.origin}/silent`),
          t.sleep(65_000).then(() => undefined)
        ])
        t.ok(site.seen.includes("GET /silent"), "the server has the request")
        t.ok(told !== undefined, "it heard nothing for 65 seconds")
        t.ok(told!.failed, `told: ${told!.said}`)
      })
    },
    { limit: 90_000 }
  ),
  left(
    "tools.pictures-each-turn",
    "Shows the model the screen before each turn, only when it asks, only where words don't do, or never",
    ["G1"],
    ["BrowserTools.test.ts:194", "BrowserTools.test.ts:223", "BrowserTools.test.ts:248", "BrowserTools.test.ts:273"],
    "Ways to choose that only the old library has. In the new one a screenshot is a tool that a model calls, or that a program leaves out."
  ),
  left(
    "tools.placement",
    "Shows a crop around a point before it clicks there",
    ["G1"],
    ["BrowserTools.test.ts:145"],
    "An option of the old library's own."
  ),
  behaviour(
    "tools.stay-on-page",
    "A model can be kept on one page: a tab that its click opens isn't gone to, and the click isn't told as failed",
    ["G1"],
    ["PageControl.test.ts:362", "PageControl.test.ts:404"],
    async (t) => {
      await t.on({
        "/": html(`<h1>Shop</h1><a href="/terms" target="_blank">Terms</a><button>Buy</button>`),
        "/terms": html("<h1>The small print</h1>")
      }, async (_, browser) => {
        if (t.library === "new") {
          const { Browser, Effect, Page } = browser.lib as any
          const alone = Effect.flatMap(Page.Page, (tab: any) => tab.opener === undefined ? Effect.void : Page.close)
          t.after(browser.run(Browser.onPage(Effect.never, alone)).cancel)
          await t.sleep(200)
        }
        const model = await modelOn(t, browser, t.library === "old" ? { follow: "never" } : {})
        const told = await model.click(refIn((await model.look()).said, `link "Terms"`))
        const now = await model.look()
        t.ok(now.said.includes("Buy") && !now.said.includes("The small print"), `it reads: ${now.said}`)
        t.ok(!told.failed, `told: ${told.said}`)
      })
    }
  ),
  left(
    "tools.task",
    "Gives a policy the task that the model has",
    ["G1"],
    ["PageControl.test.ts:254"],
    "Belongs to the policies, which were dropped. A guard is the program's own function, which knows the task."
  ),
  left("tools.inspect", "Reads inside a CSS selector, and narrows a list's options", ["G1"], [
    "PageControl.test.ts:283"
  ], "A tool of the old library's own, over selectors. What it is for is in tools.find and tools.choices."),
  left(
    "tools.boxes",
    "Gives each control's place in the outline if asked",
    ["G1"],
    ["PageControl.test.ts:110"],
    "An option of the old library's own. A ref does what the place is for."
  )
]
