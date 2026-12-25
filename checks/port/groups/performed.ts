/** Acts done for viewers: a pointer that travels, keys at a person's pace, a wheel that turns. */
import type { Browser, Options, Page } from "../driver.ts"
import { behaviour, html, left, onlyTheFirst, type Test } from "../harness.ts"
import { noting, seen, telling, told, valueOf } from "./input.ts"

const presented: Options = { presented: true, viewport: { width: 800, height: 600 } }
const distant =
  `<body style="margin:0;height:2400px">${noting}<button id="target" style="position:absolute;top:1500px;left:300px;width:160px;height:50px">Target</button></body>`
const pad = (more = "") => html(`${telling}<div id="pad" style="width:780px;height:560px">Pad</div>${more}`)

/** Performs an act with the chance that this seed gives, so that two acts can be held to each other. */
const seeded = async (t: Test, browser: Browser, page: Page) => {
  const lib = browser.lib as any
  const random = await import(
    t.library === "old"
      ? new URL("../../../../port-old/node_modules/effect/dist/Random.js", import.meta.url).href
      : "effect/Random"
  )
  const view = t.library === "old" ? (await browser.run<any>(lib.Presentation.make())).view(page.raw) : lib.Page
  return (seed: string, act: (view: any) => any): Promise<unknown> =>
    browser.run(act(view).pipe(random.withSeed(seed)), page)
}

/** Works with parts of a program's own: the way of the pointer, or how the wheel turns. */
const swapped = async (
  browser: Browser,
  page: Page,
  parts: {
    /** Where the pointer is after each stretch of so many milliseconds. */
    readonly path?: (to: { x: number; y: number }) => ReadonlyArray<{ x: number; y: number; after: number }>
    readonly wheel?: { readonly steps: number; readonly every: number }
  },
  act: (view: any, lib: any) => unknown
): Promise<unknown> => {
  const lib = browser.lib as any
  const { Effect, Stream } = lib
  if (browser.lib["InputStyle"] !== undefined) {
    const { path, wheel } = parts
    const presenter = await browser.run(lib.Presentation.make({
      pacing: { ...lib.Presentation.human, expected: 0, surprise: 0, unrelated: 0 },
      ...(path !== undefined && {
        motion: {
          plan: (_from: unknown, to: any) => {
            let at = 0
            return Effect.succeed(path(to).map(({ after, x, y }) => ({ x, y, afterMillis: at += after })))
          }
        }
      })
    }))
    // The presenter brings a wheel of its own.
    const effect: any = act(wheel === undefined ? presenter.view(page.raw) : page.raw, lib)
    return browser.run(
      wheel === undefined ? effect : effect.pipe(lib.InputStyle.provide({
        ...lib.InputStyle.plain,
        wheel: (dx: number, dy: number) =>
          Effect.succeed(Array.from({ length: wheel.steps }, (_, i) => ({
            dx: dx / wheel.steps,
            dy: dy / wheel.steps,
            afterMillis: i * wheel.every
          })))
      }))
    )
  }
  const { path, wheel } = parts
  let effect: any = act(lib.Page, lib)
  if (path !== undefined) {
    effect = Effect.provideService(
      effect,
      lib.Presentation.Path,
      (_: unknown, to: any) =>
        Stream.fromIterable(path({ x: to.x + to.width / 2, y: to.y + to.height / 2 })).pipe(
          Stream.mapEffect(({ after, x, y }: any) => Effect.delay(Effect.succeed({ x, y }), after))
        )
    )
  }
  if (wheel !== undefined) {
    effect = Effect.provideService(effect, lib.Presentation.Scrolling, (by: any) =>
      Stream.range(1, wheel.steps).pipe(
        Stream.mapEffect((i: number) =>
          Effect.delay(Effect.succeed({ x: by.x * i / wheel.steps, y: by.y * i / wheel.steps }), wheel.every)
        )
      ))
  }
  return browser.run(effect, page)
}

export default [
  behaviour(
    "performed.travels",
    "Moves the pointer to its target along the way when acts are shown to viewers, and at once when they aren't",
    ["B3", "F5", "F7"],
    ["Presentation.test.ts:290", "MotionIntegration.test.ts:116"],
    async (t) => {
      const moves = (options: Options) =>
        t.on(pad(), async (page) => {
          await page.click({ x: 100, y: 100 })
          await page.click({ x: 700, y: 500 })
          const all = await seen(page, "mousemove")
          t.is((await seen(page, "click")).map(({ x, y }) => [x, y]), [[100, 100], [700, 500]], "clicks")
          return all.length
        }, { ...options, viewport: { width: 800, height: 600 } })
      const plain = await moves({})
      const shown = await moves({ presented: true })
      t.ok(plain <= 6, `it moved ${plain} times without viewers`)
      t.ok(shown > 15, `it moved only ${shown} times for viewers`)
    }
  ),
  behaviour(
    "performed.like-a-hand",
    "Moves the pointer slowly at both ends and fast between them, never outside of what the tab shows",
    ["F7"],
    ["Motion.test.ts:95", "Motion.test.ts:131"],
    (t) =>
      t.on(pad(), async (page) => {
        await page.hover({ x: 60, y: 60 })
        await page.evaluate(() => {
          ;(window as any).seen.length = 0
        })
        await page.hover({ x: 740, y: 540 })
        const moves = await seen(page, "mousemove")
        const steps = moves.slice(1).map((move, i) => Math.hypot(move.x - moves[i]!.x, move.y - moves[i]!.y))
        const fastest = Math.max(...steps)
        t.ok(steps[0]! < fastest / 2 && steps.at(-1)! < fastest / 2, `steps of ${steps.map(Math.round).join(" ")}`)
        t.ok(moves.every(({ x, y }) => x >= 0 && y >= 0 && x <= 800 && y <= 600), "it stays in the tab")
        t.is([moves.at(-1)!.x, moves.at(-1)!.y], [740, 540], "where it ends")
      }, presented)
  ),
  behaviour(
    "performed.goes-on-from-there",
    "Starts each way of the pointer where the last one ended, also when that was interrupted",
    ["B3", "F7"],
    ["Track.test.ts:141", "Track.test.ts:367", "MotionIntegration.test.ts:455"],
    (t) =>
      t.on(pad(), async (page, _, site) => {
        const moving = page.hover({ x: 760, y: 550 })
        await told(t, site, "mousemove")
        // Long enough to be well away from where it began.
        await t.sleep(450)
        await moving.cancel()
        // One move may still be on its way to the page.
        await t.sleep(100)
        const first = (await seen(page, "mousemove")).at(-1)!
        await t.sleep(200)
        t.is((await seen(page, "mousemove")).at(-1), first, "the last move, a moment after it was interrupted")
        await page.hover({ x: 40, y: 40 })
        const all = await seen(page, "mousemove")
        const next = all[all.findIndex(({ at }) => at === first.at) + 1]!
        const gap = Math.hypot(next.x - first.x, next.y - first.y)
        t.ok(gap < 60, `the next way begins ${Math.round(gap)} pixels from where the pointer was`)
      }, presented)
  ),
  behaviour(
    "performed.same-again",
    "Performs a program the same way again when it is given the same seed",
    ["F7", "B3"],
    ["Motion.test.ts:46", "Presentation.test.ts:96"],
    async (t) => {
      const way = () =>
        t.on(pad(), async (page, browser) => {
          const { Effect } = browser.lib as any
          const perform = await seeded(t, browser, page)
          await perform(
            "again",
            (view) => Effect.andThen(view.hover({ x: 300, y: 300 }), view.hover({ x: 700, y: 100 }))
          )
          return (await seen(page, "mousemove")).map(({ x, y }) => `${Math.round(x)},${Math.round(y)}`)
        }, presented)
      const [first, second] = [await way(), await way()]
      // The page may get two moves as one, so each way is held to the other's places.
      const known = new Set(second)
      const same = first.filter((at) => known.has(at)).length / first.length
      t.ok(first.length > 10 && same > 0.7, `${Math.round(same * 100)}% of ${first.length} places are the same`)
    }
  ),
  behaviour(
    "performed.stays-put",
    "Goes to where the pointer is already, or a hair beside it, without ado",
    ["F7"],
    ["Motion.test.ts:59"],
    (t) =>
      t.on(pad(), async (page) => {
        await page.hover({ x: 300, y: 300 })
        await page.hover({ x: 300, y: 300 })
        await page.hover({ x: 300.4, y: 300.2 })
        await page.click({ x: 300, y: 300 })
        t.is((await seen(page, "click")).map(({ x, y }) => [x, y]), [[300, 300]])
      }, presented)
  ),
  behaviour(
    "performed.pace-of-keys",
    "Types at a person's pace, with uneven gaps between the keys",
    ["B3", "F5"],
    ["Presentation.test.ts:46", "Input.test.ts:14"],
    (t) =>
      t.on(html(`${noting}<input id="note" aria-label="Note" style="width:300px">`), async (page) => {
        await page.fill({ label: "Note" }, "proof of work and more")
        const downs = await seen(page, "keydown")
        t.is(await valueOf(page, "note"), "proof of work and more")
        const gaps = downs.slice(1).map(({ at }, i) => at - downs[i]!.at)
        const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length
        t.ok(mean > 60 && mean < 400, `${Math.round(mean)} ms from key to key`)
        t.ok(Math.max(...gaps) > 1.3 * Math.min(...gaps), "the gaps are uneven")
      }, presented)
  ),
  behaviour(
    "performed.holds-a-press",
    "Holds the pointer's button and each key down for a moment, as a finger does, so viewers and pages see the press",
    ["B3", "F5"],
    ["Presentation.test.ts:46", "Presentation.test.ts:125"],
    (t) =>
      t.on(html(`${noting}<button id="b">Press</button><input id="note" aria-label="Note">`), async (page) => {
        await page.click("Press")
        await page.fill({ label: "Note" }, "held")
        const mouse = await seen(page, "mousedown", "mouseup")
        const held = mouse[1]!.at - mouse[0]!.at
        t.ok(held >= 25, `the button was down for ${Math.round(held)} ms`)
        const keys = await seen(page, "keydown", "keyup")
        const times = keys.filter(({ type }) => type === "keydown").map((down) =>
          keys.find((up) => up.type === "keyup" && up.code === down.code && up.at >= down.at)!.at - down.at
        )
        t.ok(Math.min(...times) >= 25, `the keys were down for ${times.map(Math.round).join(", ")} ms`)
      }, presented)
  ),
  behaviour(
    "performed.wheel",
    "Turns the wheel in notches over a while, and gets to the exact place",
    ["B3", "F5"],
    ["Presentation.test.ts:138", "Presentation.test.ts:402"],
    (t) =>
      t.on(html(`${noting}<div style="height:5000px">Tall</div>`), async (page) => {
        await page.scroll({ y: 1050 })
        await t.until(async () => Math.abs(await page.evaluate(() => scrollY) - 1050) <= 1, "it scrolled by 1050", 3000)
        const wheels = await seen(page, "wheel")
        t.ok(wheels.length >= 5, `it turned the wheel ${wheels.length} times`)
        t.ok(wheels.at(-1)!.at - wheels[0]!.at > 200, "it took a while")
      }, presented)
  ),
  behaviour(
    "performed.own-wheel",
    "Turns the wheel as the program's own schedule says, and gets to the exact place",
    ["B3"],
    ["Presentation.test.ts:158", "Presentation.test.ts:402"],
    (t) =>
      t.on(html(`${noting}<div style="height:5000px">Tall</div>`), async (page, browser) => {
        await swapped(browser, page, { wheel: { steps: 8, every: 40 } }, (view) =>
          t.library === "old" ? view.scroll({ dy: 1000 }) : view.scroll({ y: 1000 }))
        await t.until(
          async () =>
            Math.abs(
              await page.evaluate(() =>
                scrollY
              ) - 1000
            ) <= 1,
          "it scrolled by 1000",
          3000
        )
        const wheels = await seen(page, "wheel")
        t.ok(wheels.length >= 6 && wheels.length <= 8, `it turned the wheel ${wheels.length} times`)
      }, { viewport: { width: 800, height: 600 } })
  ),
  behaviour(
    "performed.own-path",
    "Moves the pointer along the program's own path",
    ["B3", "F7"],
    ["MotionIntegration.test.ts:116", "MotionIntegration.test.ts:219"],
    (t) =>
      t.on(pad(), async (page, browser) => {
        await swapped(browser, page, {
          path: (to) => [{ x: 50, y: 500, after: 60 }, { x: 600, y: 500, after: 60 }, { ...to, after: 60 }]
        }, (view) => view.click({ x: 600, y: 100 }))
        const moves = (await seen(page, "mousemove")).map(({ x, y }) => `${x},${y}`)
        t.ok(moves.includes("50,500") && moves.includes("600,500"), `it moved over ${moves.join(" ")}`)
        t.is((await seen(page, "click")).map(({ x, y }) => [x, y]), [[600, 100]])
      }, { viewport: { width: 800, height: 600 } })
  ),
  behaviour(
    "performed.path-that-misses",
    "Presses nothing when the program's own path ends somewhere else than at the target",
    ["B3", "F7"],
    ["MotionIntegration.test.ts:172", "Input.regressions.test.ts:155"],
    (t) =>
      t.on(
        html(`${noting}<button id="yes" style="position:absolute;left:10px;top:10px">Keep</button>
        <button id="no" style="position:absolute;left:300px;top:300px;width:200px;height:100px">Delete</button>`),
        async (page, browser) => {
          const [keep] = await page.find({ role: "button", name: "Keep" })
          await swapped(browser, page, { path: () => [{ x: 400, y: 350, after: 50 }] }, (view, lib) =>
            t.library === "old"
              ? view.click(keep!.handle)
              : view.click(keep!.handle).pipe(lib.Effect.timeout("3 seconds"))).catch(() => {})
          t.is((await seen(page, "click")).filter(({ on }) => on === "no").length, 0, "clicks on the wrong button")
        },
        { viewport: { width: 800, height: 600 }, patience: 1000 }
      )
  ),
  behaviour(
    "performed.scrolls-to-it",
    "Gets to a button out of view by turning the wheel, so that viewers see where it goes, and clicks it once",
    ["B3", "F5"],
    ["Rhythm.test.ts:109"],
    (t) =>
      t.on(distant, async (page) => {
        await page.click("Target")
        const all = await seen(page, "wheel", "mousedown", "click")
        t.is(all.filter(({ on, type }) => type === "click" && on === "target").length, 1, "clicks")
        const wheels = all.filter(({ type }) => type === "wheel")
        t.ok(wheels.length > 0, "it turned the wheel")
        t.ok(wheels.every(({ dy, trusted }) => trusted && dy > 0), "the wheel turned down")
        t.is(all[0]?.type, "wheel", "what came first")
      }, presented)
  ),
  behaviour(
    "performed.wheel-that-does-nothing",
    "Gets to a button deep in a part that scrolls, though the page swallows the wheel",
    ["B3"],
    ["Rhythm.test.ts:153"],
    (t) =>
      t.on(
        html(
          `${noting}<div id="scroller" style="width:500px;height:250px;overflow:auto;margin:20px"><div style="height:6000px;position:relative"><button id="target" style="position:absolute;top:5000px;left:200px">Target</button></div></div><script>document.addEventListener("wheel",(event)=>event.preventDefault(),{passive:false})</script>`
        ),
        async (page) => {
          await page.click("Target")
          t.is((await seen(page, "click")).filter(({ on }) => on === "target").length, 1, "clicks")
        },
        presented
      )
  ),
  behaviour(
    "performed.refused-stays-put",
    "Doesn't move or scroll toward what a guard refuses, or hasn't allowed yet, and asks about each act once",
    ["B2", "B3"],
    ["Rhythm.test.ts:183"],
    async (t) => {
      await t.on(distant, async (page) => {
        await t.fails(page.click("Target"), "refused")
        t.is(await page.evaluate(() => scrollY), 0, "how far it scrolled when refused")
        t.is((await seen(page)).length, 0, "what the page noticed when refused")
      }, { ...presented, guard: async ({ kind }) => kind === "click" ? "not that" : true })
      let asked = 0
      let allow = () => {}
      const allowed = new Promise<void>((done) => allow = done)
      const site = await t.site({
        "/": distant.replace(noting, `${telling}<script>addEventListener("scroll",()=>fetch("/told-scroll"))</script>`)
      })
      await t.open({
        ...presented,
        guard: async ({ kind }) => {
          if (kind !== "click") return true
          asked++
          await allowed
          return true
        }
      }, async ({ page }) => {
        await page.goto(`${site.origin}/`)
        const clicking = page.click("Target")
        await t.until(() => asked > 0, "the guard is asked")
        await t.sleep(300)
        t.is(site.seen.filter((one) => one.includes("told")), [], "what the page noticed while the guard decided")
        allow()
        await clicking
        t.is([asked, (await seen(page, "click")).length], [1, 1], "times asked, and clicks")
      })
    }
  ),
  behaviour(
    "performed.changed-on-the-way",
    "Presses nothing if the approved button has become another one on the way to it, and says that it pressed nothing",
    ["B2", "B3"],
    ["Rhythm.test.ts:230"],
    (t) =>
      t.on(
        distant +
          `<script>document.addEventListener("wheel",()=>{target.textContent="Buy now"},{once:true});addEventListener("scroll",()=>{target.textContent="Buy now"},{once:true})</script>`,
        async (page) => {
          const failure = await t.fails(page.click("Target"))
          t.is(failure.sent, false, "whether the page may have noticed")
          t.is((await seen(page, "mousedown", "click")).length, 0, "presses")
        },
        { ...presented, patience: 1000, guard: onlyTheFirst() }
      )
  ),
  behaviour(
    "performed.changed-while-scrolled",
    "Presses nothing if the approved button becomes another one as it is scrolled into view, with no viewers either",
    ["B2", "B1"],
    ["Rhythm.test.ts:230"],
    (t) =>
      t.on(
        distant + `<script>addEventListener("scroll",()=>{target.textContent="Buy now"},{once:true})</script>`,
        async (page) => {
          const failure = await page.click("Target").then(() => undefined, (error) => error)
          t.is((await seen(page, "mousedown", "click")).length, 0, "presses")
          t.ok(failure !== undefined, "it says that it clicked")
        },
        { patience: 1000, guard: onlyTheFirst() }
      )
  ),
  behaviour(
    "performed.link-changed-while-scrolled",
    "Follows nothing if the approved link leads elsewhere by the time it is scrolled into view",
    ["B2", "B1"],
    ["Rhythm.test.ts:230"],
    (t) =>
      t.on(
        html(`${noting}<div style="height:1600px"></div><a id="a" href="#receipt">Receipt</a>
          <script>addEventListener("scroll",()=>{a.href="#elsewhere"},{once:true})</script>`),
        async (page) => {
          await page.click("Receipt").catch(() => {})
          t.is(await page.evaluate(() => location.hash), "", "where it led")
        },
        { patience: 1000, guard: onlyTheFirst() }
      )
  ),
  behaviour(
    "performed.changed-under-the-pointer",
    "Presses nothing if the approved button becomes another one as the pointer comes over it",
    ["B2", "B1"],
    ["Rhythm.test.ts:230"],
    async (t) => {
      for (const presented of [false, true]) {
        await t.on(
          html(
            `${noting}<button style="position:absolute;left:300px;top:200px" onmouseover="this.textContent='Buy now'">Details</button>`
          ),
          async (page) => {
            const failure = await page.click("Details").then(() => undefined, (error) => error)
            t.is((await seen(page, "mousedown", "click")).length, 0, presented ? "presses, presented" : "presses")
            t.ok(failure !== undefined, "it says that it clicked")
          },
          { patience: 1000, presented, guard: onlyTheFirst() }
        )
      }
    }
  ),
  behaviour(
    "performed.drag-out-of-view",
    "Drags from one place to another that are both out of view at first",
    ["B1", "B3"],
    ["Rhythm.test.ts:251"],
    async (t) => {
      for (const options of [presented, { viewport: { width: 800, height: 600 } }]) {
        await t.on(
          `<!doctype html><body style="margin:0;height:3000px">${noting}<button id="from" style="position:absolute;top:1400px;left:250px;width:100px;height:60px">From</button><button id="to" style="position:absolute;top:1550px;left:420px;width:100px;height:60px">To</button></body>`,
          async (page) => {
            await page.drag("From", "To")
            const presses = await seen(page, "mousedown", "mouseup")
            t.is(presses.map(({ on, type }) => [type, on]), [["mousedown", "from"], ["mouseup", "to"]])
          },
          options
        )
      }
    }
  ),
  behaviour(
    "performed.drag-too-far",
    "Drags nothing halfway where both ends can't be in view at once: it does it all, or fails before it presses",
    ["B1", "B3"],
    ["Rhythm.test.ts:251"],
    (t) =>
      t.on(
        `<!doctype html><body style="margin:0;height:4000px">${noting}<button id="from" style="position:absolute;top:1400px;left:250px;width:100px;height:60px">From</button><button id="to" style="position:absolute;top:2600px;left:420px;width:100px;height:60px">To</button></body>`,
        async (page) => {
          const failed = await page.drag("From", "To").then(() => undefined, (error) => error)
          const presses = (await seen(page, "mousedown", "mouseup")).map(({ on, type }) => `${type} ${on}`)
          if (failed === undefined) t.is(presses, ["mousedown from", "mouseup to"], "what it says it did")
          else t.is(presses, [], "what it pressed, though it failed")
        },
        { ...presented, patience: 1000 }
      )
  ),
  behaviour(
    "performed.two-tabs",
    "Works in one tab at once while the pointer travels in another, and neither waits for the other",
    ["B3", "A4", "F5"],
    ["Presentation.test.ts:311"],
    (t) =>
      t.on(pad(), async (page, browser, site) => {
        const behind = await browser.newPage(`${site.origin}/`)
        const gliding = swapped(browser, page, {
          path: (to) =>
            Array.from({ length: 40 }, (_, i) => ({ x: to.x * (i + 1) / 40, y: to.y * (i + 1) / 40, after: 75 }))
        }, (view) => view.hover({ x: 700, y: 500 }))
        let isGliding = true
        void gliding.then(() => isGliding = false)
        await t.sleep(300)
        const began = Date.now()
        await behind.click({ x: 400, y: 300 })
        t.ok(isGliding, `the other tab's click ended ${Date.now() - began} ms later, after the pointer's way`)
        await gliding
        t.is((await seen(behind, "click")).length, 1, "clicks in the other tab")
        t.is((await seen(page, "mousemove")).at(-1)!.x, 700, "where the pointer ended")
      }, { viewport: { width: 800, height: 600 } })
  ),
  behaviour(
    "performed.longer-than-input-may-wait",
    "Takes the time that showing an act needs, though input is given less time for its own work",
    ["B3", "F5"],
    ["Presentation.test.ts:425"],
    (t) =>
      t.on(pad(), async (page, browser) => {
        const path = (to: { x: number; y: number }) =>
          Array.from({ length: 10 }, (_, i) => ({ x: to.x * (i + 1) / 10, y: to.y * (i + 1) / 10, after: 150 }))
        await swapped(browser, page, { path }, (view) => view.drag({ x: 100, y: 500 }, { x: 600, y: 300 }))
        t.is((await seen(page, "mousedown", "mouseup")).map(({ type }) => type), ["mousedown", "mouseup"])
      }, {
        viewport: { width: 800, height: 600 },
        patience: 1000,
        ...(t.library === "old" && { old: { actionTimeout: 1000 } })
      })
  ),
  behaviour(
    "performed.pause-before",
    "Waits a moment before each act for viewers, as a person does",
    ["F5"],
    ["Presentation.test.ts:343"],
    (t) =>
      t.on(pad(), async (page) => {
        await page.click({ x: 300, y: 300 })
        const began = Date.now()
        // The pointer is there already, so what takes time is the pause.
        for (let i = 0; i < 4; i++) await page.click({ x: 300, y: 300 })
        const mean = (Date.now() - began) / 4
        t.ok(mean > 200 && mean < 3000, `each click took ${Math.round(mean)} ms`)
      }, presented)
  ),
  behaviour(
    "performed.pause-for-news",
    "Waits longer before the first act on a new page than before the next one on the same, as viewers read it first",
    ["F5"],
    ["Presentation.test.ts:343"],
    (t) =>
      t.on(pad(), async (page, browser) => {
        const click = await seeded(t, browser, page)
        const took = async (seed: string, before: () => Promise<unknown> = async () => {}) => {
          const began = Date.now()
          await before()
          await click(seed, (view) => view.click({ x: 300, y: 300 }))
          return Date.now() - began
        }
        // Loaded by the page itself, as an act of the program's would have a pause of its own.
        const reload = async () => {
          const began = await page.evaluate(() => {
            setTimeout(() => location.reload())
            return performance.timeOrigin
          })
          await t.until(
            async () => await page.evaluate(() => performance.timeOrigin).catch(() => began) !== began,
            "a new page"
          )
        }
        await took("first")
        const longer: Array<number> = []
        for (let i = 0; i < 7; i++) {
          const same = await took(`act ${i}`)
          longer.push(await took(`act ${i}`, reload) - same)
        }
        const middle = longer.toSorted((a, b) => a - b)[3]!
        const began = Date.now()
        await reload()
        const loading = Date.now() - began
        t.ok(
          middle > loading + 80,
          `the pause on a new page is ${middle} ms longer, of which ${loading} are its loading`
        )
      }, presented),
    { limit: 60_000 }
  ),
  behaviour(
    "performed.told-before-it-goes",
    "Lets the program show what is about to be acted on, and where that is, before the pointer sets off",
    ["F5"],
    ["Presentation.test.ts:438", "Presentation.test.ts:486"],
    (t) =>
      t.on(
        html(
          `${telling}<button id="b" style="position:absolute;left:500px;top:400px;width:100px;height:40px">Submit</button>`
        ),
        async (page, browser, site) => {
          const lib = browser.lib as any
          const { Effect } = lib
          const announced: Array<unknown> = []
          const early: Array<string> = []
          const note = (name: string, x: number, y: number) =>
            Effect.andThen(
              Effect.sync(() => announced.push([name, Math.round(x), Math.round(y)])),
              Effect.andThen(
                Effect.sleep(300),
                Effect.sync(() => early.push(...site.seen.filter((one: string) => one.includes("told"))))
              )
            )
          if (t.library === "old") {
            const presenter = await browser.run(lib.Presentation.make({
              lead: ({ subject, x, y }: any) => note(subject.name, x, y)
            }))
            const [button] = await page.find({ role: "button", name: "Submit" })
            await browser.run(presenter.view(page.raw).click(button!.handle))
          } else {
            await browser.run(
              lib.Page.click(lib.Locator.role("button", { name: "Submit" })).pipe(
                lib.Presentation.perform,
                // The act has a ref, and the outline where that is.
                lib.Act.transform((perform: any, act: any) =>
                  Effect.gen(function*(): Generator<any, any, any> {
                    const [node] = yield* lib.Page.find(lib.Locator.make("it", (root: any) => {
                      const all = (
                        node: any
                      ): ReadonlyArray<any> => [
                        ...(node.ref === act.element.ref ? [node] : []),
                        ...node.children.flatMap((child: any) => child.tag === undefined ? [] : all(child))
                      ]
                      return all(root)
                    }))
                    yield* note(act.element.name, node.box.x + node.box.width / 2, node.box.y + node.box.height / 2)
                    yield* perform
                  })
                )
              ),
              page
            )
          }
          t.is(announced, [["Submit", 550, 420]], "what it was told")
          t.is(early, [], "what the page noticed meanwhile")
          t.is((await seen(page, "click")).length, 1, "clicks")
        },
        { viewport: { width: 800, height: 600 } }
      )
  ),
  behaviour(
    "performed.slow-connection",
    "Types at an even pace through a slow connection, rather than wait for each key's answer",
    ["B3", "A1"],
    ["Input.test.ts:14", "NativeFrames.latency.ts:113", "MotionIntegration.test.ts:378"],
    async (t) => {
      const { relay, startChrome } = await import("../chrome.ts")
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const between = await relay(chrome.endpoint, 100)
      t.after(between.close)
      await t.on(html(`${noting}<input id="note" aria-label="Note" style="width:300px">`), async (page) => {
        await page.fill({ label: "Note" }, "proof of work and more")
        const downs = await seen(page, "keydown")
        t.is(await valueOf(page, "note"), "proof of work and more")
        const gaps = downs.slice(1).map(({ at }, i) => at - downs[i]!.at)
        const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length
        t.ok(mean < 300, `${Math.round(mean)} ms from key to key, at 200 ms for each way there and back`)
        await page.hover({ x: 600, y: 500 })
        const moves = (await seen(page, "mousemove")).slice(-12)
        const steps = moves.slice(1).map(({ at }, i) => at - moves[i]!.at)
        const pace = steps.reduce((a, b) => a + b, 0) / steps.length
        t.ok(pace < 100, `${Math.round(pace)} ms from one place of the pointer to the next`)
      }, { endpoint: between.endpoint, presented: true })
    }
  ),

  left(
    "performed.minutes-long",
    "Refuses a performance that would last for minutes, before it presses anything",
    ["B3"],
    ["Presentation.test.ts:83", "Input.regressions.test.ts:125"],
    "see `input.long-schedules`"
  ),
  left(
    "performed.lead-without-end",
    "Fails an act in time whose program-given preparation never ends",
    ["F5"],
    ["Presentation.test.ts:520"],
    "the new library leaves every limit of time to the program, as its README says"
  ),
  left(
    "performed.callers-clock",
    "Goes on performing under a program whose own clock stands still, as a test's does",
    ["B3", "A10"],
    ["Input.regressions.test.ts:221", "NativeFrames.latency.ts:84"],
    "only a test with a clock of its own over a real Chrome notices; the new library has a test browser for that"
  )
]
