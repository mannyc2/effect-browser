/** Screenshots and live pictures. What a picture shows is read back from its pixels, in a tab of the test's own. */
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { startChrome } from "../chrome.ts"
import type { Box, Browser, Page, Shot, Task } from "../driver.ts"
import { behaviour, html, left, type Served, sleep, type Test } from "../harness.ts"
import { meddler, tellChrome } from "../meddle.ts"

type Rgb = readonly [number, number, number]
interface Look {
  readonly width: number
  readonly height: number
  readonly at: ReadonlyArray<Rgb>
}
interface Seen {
  readonly data: Uint8Array
  /** The size that the library says it has. */
  readonly width: number
  readonly height: number
  readonly shownAt: number
  /** When the reader got it, on this computer's clock. */
  readonly got: number
}

/** Decodes pictures in a tab of its own, and gives the colours at these places, in fractions of each picture. */
const look = async (
  browser: Browser,
  shots: ReadonlyArray<Pick<Shot, "data">>,
  points: ReadonlyArray<readonly [number, number]> = [[0.5, 0.5]]
): Promise<ReadonlyArray<Look>> => {
  const tab = await browser.newPage()
  const all: Array<Look> = []
  for (const { data } of shots) {
    all.push(
      await tab.evaluate(
        async ({ points, text }: { text: string; points: ReadonlyArray<readonly [number, number]> }) => {
          const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
          const bitmap = await createImageBitmap(new Blob([bytes]))
          const { height, width } = bitmap
          const canvas = new OffscreenCanvas(width, height).getContext("2d")!
          canvas.drawImage(bitmap, 0, 0)
          const at = points.map(([x, y]) => {
            const [r = 0, g = 0, b = 0] = canvas.getImageData(
              Math.min(width - 1, Math.floor(x * width)),
              Math.min(height - 1, Math.floor(y * height)),
              1,
              1
            ).data
            return [r, g, b] as const
          })
          return { width, height, at }
        },
        { text: Buffer.from(data).toString("base64"), points }
      ) as Look
    )
  }
  await tab.close()
  return all
}
const colours: Record<string, Rgb> = {
  red: [255, 0, 0],
  green: [0, 255, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  white: [255, 255, 255],
  black: [0, 0, 0]
}
const called = ([r, g, b]: Rgb): string =>
  Object.entries(colours).find(([, [x, y, z]]) => Math.max(Math.abs(r - x), Math.abs(g - y), Math.abs(b - z)) < 70)
    ?.[0] ??
    `rgb ${r} ${g} ${b}`
/** The colour in the middle of each picture. */
const middles = async (browser: Browser, shots: ReadonlyArray<Pick<Shot, "data">>) =>
  (await look(browser, shots)).map(({ at }) => called(at[0]!))

/** Now, on the clock that the library stamps its pictures with. */
const now = (t: Test, browser: Browser): Promise<number> =>
  t.library === "old" ? browser.run<number>(browser.raw.now) : Promise.resolve(Date.now())

interface Live {
  readonly shots: Array<Seen>
  readonly task: Task<void>
}
/** Reads the page live, until `task` is canceled. `each` holds the reader up after each picture. */
const live = (t: Test, browser: Browser, page: Page, each?: (seen: Seen) => Promise<unknown>): Live => {
  const { Effect, Frame, Page, Stream } = browser.lib as any
  const shots: Array<Seen> = []
  const note = (shot: any) =>
    Effect.promise(async () => {
      const { height, width } = t.library === "old" ? shot : shot.box
      const shownAt = t.library === "old" ? shot.hostTime : shot.shownAt.epochMilliseconds
      const seen = { data: shot.data, width, height, shownAt, got: Date.now() }
      shots.push(seen)
      await each?.(seen)
    })
  const pictures = t.library === "old"
    // One who joins a page at rest finds its picture beside the stream.
    ? Stream.unwrap(
      Effect.map(
        Frame.capture(page.raw),
        ({ current, stream }: any) => current === undefined ? stream : Stream.merge(Stream.make(current), stream)
      )
    )
    : Page.screencast
  return { shots, task: browser.run(Stream.runForEach(pictures, note), page) }
}
const come = (t: Test, { shots }: Live, count: number, within?: number) =>
  t.until(() => shots.length >= count, `${count} live pictures`, within)

/** A Chrome of the test's own, with a relay in front that can change what passes. */
const troubled = async (t: Test, args: ReadonlyArray<string> = []) => {
  const chrome = await startChrome(t.chrome, args)
  t.after(chrome.close)
  const relay = await meddler(chrome.endpoint)
  t.after(relay.close)
  return { chrome, relay }
}

/** Something that never stops moving, in a corner. */
const spinner = `<canvas id=spinner width=40 height=40 style="position:fixed;right:0;bottom:0"></canvas><script>
  { let turn = 0; const g = spinner.getContext("2d");
  (function draw() { g.fillStyle = "hsl(" + (turn++ * 15) + ",80%,50%)"; g.fillRect(0, 0, 40, 40); requestAnimationFrame(draw) })() }
</script>`
const plain = (colour: string, more = "") =>
  html(`<style>html,body{height:100%;background:${colour};overflow:hidden}</style>${more}`)
const size = { width: 800, height: 600 }

/** Says in black and white when it was drawn, in hundredths of a second since `window.from`: 16 bits along the top. */
const dated = html(`<div id=bits style="display:flex"></div><script>
  const cells = Array.from({ length: 16 }, () => { const e = document.createElement("div"); e.style.cssText = "width:50px;height:50px"; bits.append(e); return e });
  const from = FROM;
  (function draw() {
    const n = Math.floor((Date.now() - from) / 10);
    cells.forEach((e, i) => e.style.background = n >> i & 1 ? "#fff" : "#000");
    requestAnimationFrame(draw)
  })()
</script>`)
const dates = async (browser: Browser, shots: ReadonlyArray<Pick<Shot, "data">>, from: number) => {
  const points = Array.from({ length: 16 }, (_, i) => [(i + 0.5) / 16, 25 / 600] as const)
  return (await look(browser, shots, points)).map(({ at }) =>
    from + 10 * at.reduce((sum, [r], i) => sum + (r > 128 ? 2 ** i : 0), 0)
  )
}

/** Red, but for a green quarter at the top left, and a corner that blinks. */
const quarter = plain(
  "#f00",
  `<div style="position:fixed;left:0;top:0;width:400px;height:300px;background:#0f0"></div>
  <div id=blink style="position:fixed;right:10px;bottom:10px;width:20px;height:20px"></div>
  <script>let turn = 0; setInterval(() => { blink.style.background = turn++ % 2 ? "#00f" : "#ff0" }, 30)</script>`
)

/** A picture that shows all that acts did until now, as the old library calls it. The new one's always do. */
const afterActs = (t: Test, browser: Browser, page: Page): Promise<Pick<Shot, "data">> =>
  t.library === "old" ? browser.run(browser.lib["Frame"].read(page.raw, { after: "input" })) : page.screenshot()
/** A picture of this very moment, and not one of the last quarter second, which the old library may give. */
const fresh = (t: Test, browser: Browser, page: Page): Promise<Pick<Shot, "data">> =>
  t.library === "old" ? browser.run(browser.lib["Frame"].read(page.raw, { maxAge: 0 })) : page.screenshot()
/** The screenshot sharp enough for the screen, however many pixels that has. */
const sharp = async (t: Test, browser: Browser, page: Page): Promise<Pick<Shot, "data">> =>
  t.library === "old"
    ? browser.run(browser.lib["Frame"].read(page.raw, { maxAge: 0, scale: "device" }))
    : page.screenshot()

export default [
  behaviour(
    "pictures.after-navigation",
    "A picture taken right after going to a page shows that page, though the one before never stopped moving",
    ["D1"],
    ["Page.test.ts:737", "Capture.confirm.test.ts:285", "Frame.document.test.ts:12"],
    async (t) => {
      const late: Served = async (_, response) => {
        await sleep(300)
        response.writeHead(200, { "content-type": "text/html" }).end(plain("#00f", spinner))
      }
      await t.on({ "/": plain("#f00", spinner), "/late": late }, async (page, browser, site) => {
        const reader = live(t, browser, page)
        await come(t, reader, 2)
        const shots: Array<Pick<Shot, "data">> = []
        for (let i = 0; i < 4; i++) {
          await page.goto(`${site.origin}/`)
          await sleep(200)
          await page.goto(`${site.origin}/late`)
          shots.push(await page.screenshot())
        }
        await reader.task.cancel()
        t.is(await middles(browser, shots), ["blue", "blue", "blue", "blue"], "the pictures")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.after-click",
    "A picture taken right after a click shows what the click did, though the page never stops moving and is read live",
    ["D1"],
    ["Capture.test.ts:642", "Capture.test.ts:661", "Capture.test.ts:761"],
    async (t) => {
      const page = plain(
        "#f00",
        `${spinner}<button style="position:fixed;left:0;top:0" onclick="on=!on;document.body.style.background=on?'#00f':'#f00'">Swap</button><script>var on=false</script>`
      )
      await t.on(page, async (page, browser) => {
        const reader = live(t, browser, page)
        await come(t, reader, 2)
        const shots: Array<Pick<Shot, "data">> = []
        for (let i = 0; i < 8; i++) {
          await page.click("Swap")
          shots.push(await fresh(t, browser, page))
        }
        await reader.task.cancel()
        const wanted = Array.from({ length: 8 }, (_, i) => i % 2 === 0 ? "blue" : "red")
        t.is(await middles(browser, shots), wanted, "the pictures")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.after-click-far",
    "With a browser far away, whose live pictures come late, a picture after a click still shows what the click did",
    ["D1"],
    ["Capture.test.ts:642", "Capture.confirm.test.ts:285", "Capture.test.ts:1536"],
    async (t) => {
      const { relay } = await troubled(t)
      const site = await t.site({
        "/": plain(
          "#f00",
          `${spinner}<button style="position:fixed;left:0;top:0" onclick="on=!on;document.body.style.background=on?'#00f':'#f00'">Swap</button><script>var on=false</script>`
        )
      })
      await t.open({ endpoint: relay.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        const reader = live(t, browser, page)
        await come(t, reader, 2)
        relay.decide = ({ method, what }) => what === "event" && method === "Page.screencastFrame" ? 400 : undefined
        await sleep(600)
        const shots: Array<Pick<Shot, "data">> = []
        for (let i = 0; i < 4; i++) {
          await page.click("Swap")
          shots.push(await afterActs(t, browser, page))
        }
        await reader.task.cancel()
        t.is(await middles(browser, shots), ["blue", "red", "blue", "red"], "the pictures")
      })
    }
  ),
  behaviour(
    "pictures.after-the-last-move",
    "Once a page that moved comes to rest, a picture shows how it ended",
    ["D1"],
    ["Capture.test.ts:689"],
    async (t) => {
      const moving = plain(
        "#f00",
        `<script>let turn = 0, on = true;
        (function draw() { if (!on) return; document.body.style.background = "hsl(" + (120 + turn++ % 60) + ",80%,40%)"; requestAnimationFrame(draw) })();
        window.finish = () => { on = false; document.body.style.background = "#f00" }</script>`
      )
      await t.on(moving, async (page, browser) => {
        const reader = live(t, browser, page)
        await come(t, reader, 5)
        await page.evaluate(() => (window as any).finish())
        const shots = [await fresh(t, browser, page)]
        await sleep(400)
        shots.push(await afterActs(t, browser, page))
        await reader.task.cancel()
        t.is(await middles(browser, shots), ["red", "red"], "the pictures")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.viewport",
    "A picture is a JPEG of what the window shows, also where the page is scrolled",
    ["D1"],
    ["Page.test.ts:770"],
    async (t) => {
      const block = (left: number, top: number, colour: string) =>
        `<div style="position:absolute;left:${left}px;top:${top}px;width:400px;height:300px;background:${colour}"></div>`
      const page = html(
        `<div style="height:1200px;background:#fff">${block(0, 600, "#f00")}${block(400, 600, "#0f0")}${
          block(0, 900, "#00f")
        }${block(400, 900, "#ff0")}</div>`
      )
      await t.on(page, async (page, browser) => {
        const top = await page.screenshot()
        await page.evaluate(() => window.scrollTo(0, 600))
        const bottom = await page.screenshot()
        t.is([top.type, bottom.type], ["image/jpeg", "image/jpeg"], "their type")
        t.is([bottom.data[0], bottom.data[1]], [0xff, 0xd8], "how a JPEG begins")
        const corners = [[0.01, 0.01], [0.99, 0.01], [0.01, 0.99], [0.99, 0.99]] as const
        const [first, second] = await look(browser, [top, bottom], corners)
        t.is([second!.width, second!.height], [800, 600], "its size")
        t.is(first!.at.map(called), ["white", "white", "white", "white"], "the top")
        t.is(second!.at.map(called), ["red", "green", "blue", "yellow"], "the bottom")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.part",
    "A picture of a part shows exactly that part of the window, also where the page is scrolled",
    ["D1"],
    ["Page.test.ts:838", "Page.test.ts:770"],
    async (t) => {
      const page = html(
        `<div style="height:1800px;background:#f00"><div style="position:absolute;left:80px;top:720px;width:100px;height:60px;background:#0f0"></div></div>
        <div style="position:fixed;right:0;top:0;width:50px;height:50px;background:#00f"></div>`
      )
      await t.on(page, async (page, browser) => {
        await page.evaluate(() => window.scrollTo(0, 600))
        const shots = [
          await page.screenshot({ x: 80, y: 120, width: 100, height: 60 }),
          await page.screenshot({ x: 70, y: 110, width: 120, height: 80 }),
          await page.screenshot({ x: 750, y: 0, width: 50, height: 50 })
        ]
        const corners = [[0.03, 0.04], [0.97, 0.04], [0.5, 0.5], [0.03, 0.96], [0.97, 0.96]] as const
        const [exact, around, fixed] = await look(browser, shots, corners)
        t.is([exact!.width, exact!.height], [100, 60], "its size")
        t.is(exact!.at.map(called), Array(5).fill("green"), "exactly the block")
        t.is(around!.at.map(called), ["red", "red", "green", "red", "red"], "the block and what is around it")
        t.is(fixed!.at.map(called), Array(5).fill("blue"), "what stays in place when the page scrolls")
        t.is(await page.evaluate(() => window.scrollY), 600, "where the page is")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.fine-screen",
    "On a screen with two pixels to each of the page's, what a picture shows can be clicked where it shows it",
    ["D1"],
    ["Page.test.ts:838"],
    async (t) => {
      const chrome = await startChrome(t.chrome, ["--force-device-scale-factor=2"])
      t.after(chrome.close)
      const site = await t.site({
        "/": html(
          `<body style="background:#f00"><button style="position:absolute;left:480px;top:360px;width:60px;height:40px;border:0;background:#0f0" onclick="document.title='Hit'"></button>`
        )
      })
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        t.is(await page.evaluate(() => devicePixelRatio), 2, "the screen")
        const width = await page.evaluate(() => innerWidth)
        const height = await page.evaluate(() => innerHeight)
        const grid = Array.from(
          { length: 60 * 40 },
          (_, i) => [(i % 60 + 0.5) / 60, (Math.floor(i / 60) + 0.5) / 40] as const
        )
        const [whole] = await look(browser, [await page.screenshot()], grid)
        const green = grid.filter((_, i) => called(whole!.at[i]!) === "green")
        t.ok(green.length > 0, "the button shows")
        const centre = (i: 0 | 1) => green.reduce((sum, point) => sum + point[i], 0) / green.length
        await page.click({ x: Math.round(centre(0) * width), y: Math.round(centre(1) * height) })
        t.is(await page.title(), "Hit")
        const [part] = await look(browser, [await page.screenshot({ x: 480, y: 360, width: 60, height: 40 })], [
          [0.05, 0.05],
          [0.95, 0.95]
        ])
        t.is(part!.at.map(called), ["green", "green"], "a part")
      })
    }
  ),
  behaviour(
    "pictures.sharp",
    "A program can have a page drawn with twice the pixels, for sharp pictures, and the page keeps its size and takes clicks",
    ["D1"],
    ["Paint.test.ts:66"],
    async (t) => {
      const page = html(
        `<button style="position:absolute;left:100px;top:100px;width:50px;height:50px" onclick="document.title='Hit'">Go</button>`
      )
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const site = await t.site({ "/": page })
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const { page } = browser
        const { Effect, Frame, Page } = browser.lib as any
        await page.goto(`${site.origin}/`)
        const [width = 0, height = 0] = await page.evaluate(() => [innerWidth, innerHeight])
        const inside = async () => {
          t.is(
            await page.evaluate(() => [devicePixelRatio, innerWidth, innerHeight]),
            [2, width, height],
            "the page's size"
          )
          const [shot] = await look(browser, [await sharp(t, browser, page)])
          t.is([shot!.width, shot!.height], [2 * width, 2 * height], "the picture's size")
          await page.click({ x: 125, y: 125 })
          t.is(await page.title(), "Hit")
        }
        await (t.library === "old"
          ? browser.run(
            Effect.scoped(
              Effect.andThen(
                Frame.paint(page.raw, { scale: 2 }),
                Effect.tryPromise({
                  try: inside,
                  catch: (e: unknown) => e
                })
              )
            )
          )
          : browser.run(
            Effect.andThen(
              Page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false }),
              Effect.tryPromise({ try: inside, catch: (e: unknown) => e })
            ),
            page
          ))
      })
    }
  ),
  behaviour(
    "pictures.no-such-part",
    "A part without any size, or whose numbers are none, gives no picture and an error, and the next picture is right",
    ["D1"],
    ["Page.test.ts:919"],
    async (t) => {
      await t.on(plain("#f00"), async (page, browser) => {
        const parts: ReadonlyArray<Box> = [
          { x: 0, y: 0, width: 0, height: 10 },
          { x: 0, y: 0, width: 10, height: 0 },
          { x: 0, y: 0, width: -10, height: 10 },
          { x: 0, y: 0, width: Number.NaN, height: 10 },
          { x: Number.POSITIVE_INFINITY, y: 0, width: 10, height: 10 }
        ]
        const got: Array<string> = []
        for (const part of parts) {
          got.push(
            await Promise.race([
              page.screenshot(part).then((shot) => `a picture of ${shot.data.length} bytes`, () => "refused"),
              sleep(5000).then(() => "nothing for 5 s")
            ])
          )
        }
        t.is(got, parts.map(() => "refused"), "the answers")
        const [next] = await look(browser, [await page.screenshot()])
        t.is([next!.width, next!.height, called(next!.at[0]!)], [800, 600, "red"], "the next picture")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.outside",
    "A part that lies outside of the page gives an error, not an empty picture",
    ["D1"],
    ["Page.test.ts:919"],
    async (t) => {
      await t.on(plain("#f00"), async (page) => {
        await t.fails(page.screenshot({ x: 100_000, y: 0, width: 20, height: 10 }))
        await t.fails(page.screenshot({ x: 0, y: 100_000, width: 10, height: 20 }))
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.before-first-paint",
    "A picture of a page that has drawn nothing yet waits until it has, rather than fail",
    ["D1"],
    ["Page.test.ts:794"],
    async (t) => {
      const { relay } = await troubled(t)
      const site = await t.site({ "/": plain("#0f0") })
      await t.open({ endpoint: relay.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        // What Chrome says of a page that has nothing to copy yet, as just after a navigation.
        let left = 1
        relay.decide = ({ method, what }) =>
          what === "command" && method === "Page.captureScreenshot" && left-- > 0
            ? { refuse: "Unable to capture screenshot" }
            : undefined
        const shot = await page.screenshot()
        t.is(await middles(browser, [shot]), ["green"])
      })
    }
  ),
  behaviour(
    "pictures.refused",
    "When Chrome can't give a picture, that fails and says so, and the next one works",
    ["D1"],
    ["Capture.picture.test.ts:330", "Capture.picture.test.ts:173"],
    async (t) => {
      const { relay } = await troubled(t)
      const site = await t.site({ "/": plain("#0f0") })
      await t.open({ endpoint: relay.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        relay.decide = ({ method, what }) =>
          what === "command" && method === "Page.captureScreenshot"
            ? { refuse: "the page could not answer" }
            : undefined
        const failure = await Promise.race([t.fails(page.screenshot()), sleep(20_000).then(() => undefined)])
        t.ok(failure?.message.includes("could not answer"), `it says why: ${failure?.message}`)
        relay.decide = () => undefined
        t.is(await middles(browser, [await page.screenshot()]), ["green"])
      })
    }
  ),
  behaviour(
    "pictures.many-at-once",
    "Pictures of several parts asked for at once each show their own part",
    ["D1"],
    ["Capture.picture.test.ts:262", "Capture.picture.test.ts:187"],
    async (t) => {
      const block = (left: number, top: number, colour: string) =>
        `<div style="position:absolute;left:${left}px;top:${top}px;width:400px;height:300px;background:${colour}"></div>`
      const page = plain(
        "#fff",
        block(0, 0, "#f00") + block(400, 0, "#0f0") + block(0, 300, "#00f") + block(400, 300, "#ff0")
      )
      await t.on(page, async (page, browser) => {
        for (let round = 0; round < 4; round++) {
          const shots = await Promise.all([
            page.screenshot({ x: 0, y: 0, width: 200, height: 100 }),
            page.screenshot(),
            page.screenshot({ x: 420, y: 10, width: 100, height: 200 }),
            page.screenshot({ x: 10, y: 320, width: 50, height: 50 }),
            page.screenshot()
          ])
          const looks = await look(browser, shots, [[0.05, 0.05], [0.95, 0.95]])
          t.is(looks.map(({ at, height, width }) => [width, height, ...at.map(called)]), [
            [200, 100, "red", "red"],
            [800, 600, "red", "yellow"],
            [100, 200, "green", "green"],
            [50, 50, "blue", "blue"],
            [800, 600, "red", "yellow"]
          ], `round ${round}`)
        }
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.after-many-at-once",
    "Once several pictures at once are done, the next ones, single or live, show the whole window again",
    ["D1"],
    ["Capture.picture.test.ts:262", "Capture.test.ts:986"],
    async (t) => {
      await t.on(quarter, async (page, browser) => {
        for (let i = 0; i < 3; i++) {
          await Promise.all([
            page.screenshot({ x: 0, y: 0, width: 200, height: 100 }),
            page.screenshot({ x: 500, y: 400, width: 100, height: 100 })
          ])
        }
        await sleep(1000)
        const shot = await fresh(t, browser, page)
        const reader = live(t, browser, page)
        await come(t, reader, 5)
        await reader.task.cancel()
        const looks = await look(browser, [shot, reader.shots.at(-1)!], [[0.25, 0.25], [0.75, 0.75]])
        t.is(looks.map(({ at, height, width }) => [width, height, ...at.map(called)]), [
          [800, 600, "green", "red"],
          [800, 600, "green", "red"]
        ])
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.canceled",
    "A picture that is given up midway leaves the page and the next picture as they should be",
    ["D1"],
    ["Capture.picture.test.ts:236", "Capture.picture.test.ts:262", "Capture.picture.test.ts:461"],
    async (t) => {
      await t.on(quarter, async (page, browser) => {
        await page.evaluate(() => {
          Object.assign(window, { sizes: [] })
          addEventListener("resize", () => (window as any).sizes.push(`${innerWidth} by ${innerHeight}`))
        })
        const shots: Array<Pick<Shot, "data">> = []
        for (const after of [0, 2, 5, 10, 20, 40]) {
          const part = page.screenshot({ x: 0, y: 0, width: 200, height: 100 })
          await sleep(after)
          await part.cancel()
          shots.push(await page.screenshot())
        }
        const looks = await look(browser, shots, [[0.1, 0.1], [0.75, 0.75]])
        t.is(
          looks.map(({ at, height, width }) => [width, height, ...at.map(called)]),
          shots.map(() => [800, 600, "green", "red"]),
          "the next pictures"
        )
        t.is(await page.evaluate(() => (window as any).sizes), [], "sizes that the page noticed")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.unnoticed",
    "The page doesn't notice that its picture is taken: it isn't resized, scrolled or left",
    ["D1"],
    ["Page.test.ts:838", "Capture.test.ts:525"],
    async (t) => {
      const page = html(
        `<div style="height:3000px;background:#f00"></div><script>window.noticed = [];
        for (const kind of ["resize", "scroll", "blur", "focus", "visibilitychange", "mousemove"]) {
          addEventListener(kind, () => noticed.push(kind + " " + innerWidth + " by " + innerHeight), true)
        }
        </script>`
      )
      await t.on(page, async (page) => {
        await page.evaluate(() => window.scrollTo(0, 500))
        await sleep(300)
        await page.evaluate(() => (window as any).noticed.length = 0)
        await page.screenshot()
        await page.screenshot({ x: 10, y: 10, width: 300, height: 200 })
        await sleep(300)
        t.is(await page.evaluate(() => (window as any).noticed), [], "what the page noticed")
        t.is(await page.evaluate(() => [innerWidth, innerHeight, scrollY]), [800, 600, 500], "how it is")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.long-window",
    "Takes a picture of a window as long as a long page full of photos, and goes on afterwards",
    ["D1"],
    ["Page.test.ts:919"],
    async (t) => {
      const noise = `const g = document.querySelector("canvas").getContext("2d"), all = g.createImageData(1200, 8000)
        let n = 1
        for (let i = 0; i < all.data.length; i++) all.data[i] = i % 4 === 3 ? 255 : (n = n * 16807 % 2147483647) & 255
        g.putImageData(all, 0, 0)`
      await t.on(
        html(`<canvas width="1200" height="8000" style="display:block"></canvas><script>${noise}</script>`),
        async (page) => {
          const { data } = await page.screenshot()
          t.ok(data.length > 3_500_000, `it shows all of it, in ${data.length} bytes`)
          t.is(await page.evaluate(() => innerHeight), 8000, "the window's height, afterwards")
        },
        { viewport: { width: 1200, height: 8000 } }
      )
    },
    { limit: 90_000 }
  ),
  behaviour(
    "pictures.tall-part-unnoticed",
    "A picture of something taller than the window is refused, or taken without the page noticing: a menu stays open",
    ["D1"],
    ["Page.test.ts:919"],
    async (t) => {
      const page = html(
        `<div id=menu style="position:absolute;left:10px;top:10px">Menu</div><div style="height:100vh"></div><article style="height:900px;background:#0f0">Long</article>
        <script>window.sizes = []; addEventListener("resize", () => { sizes.push(innerHeight); menu.remove() })</script>`
      )
      await t.on(page, async (page) => {
        await page.screenshot({ x: 10, y: 400, width: 300, height: 900 }).catch(() => {})
        await sleep(300)
        t.is(await page.evaluate(() => (window as any).sizes), [], "sizes that the page noticed")
        t.is((await page.find({ text: "Menu" })).length, 1, "the menu")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.while-going",
    "A picture asked for while the page goes to another comes, or fails, but doesn't keep one waiting for ever",
    ["D1"],
    ["Page.test.ts:737", "Capture.picture.test.ts:294"],
    async (t) => {
      const words = html("<h1>Here</h1>".repeat(50))
      await t.on({ "/": words, "/next": words }, async (page, _, site) => {
        let asked = 0
        for (let i = 0; i < 30; i++) {
          let isThere = false
          const going = page.goto(`${i % 2 === 0 ? site.other : site.origin}/next`).then(() => isThere = true)
          while (!isThere) {
            asked++
            const came = await Promise.race([
              page.screenshot().then(() => true, () => true),
              sleep(10_000).then(() => false)
            ])
            t.ok(came, `picture ${asked}, asked for while going to page ${i + 1}, didn't come in 10 s`)
            await sleep(asked % 7 * 3)
          }
          await going
        }
      }, { viewport: size })
    },
    { limit: 90_000 }
  ),
  behaviour(
    "pictures.stuck-page",
    "While a page's script hangs, one who waits for its picture can give up at once, and later gets one",
    ["D1"],
    ["Capture.test.ts:587", "Capture.test.ts:606", "Capture.confirm.test.ts:329", "Capture.picture.test.ts:212"],
    async (t) => {
      await t.on(plain("#0f0"), async (page, browser) => {
        await page.evaluate(() => {
          setTimeout(() => {
            const end = performance.now() + 15_000
            while (performance.now() < end) { /* hangs */ }
          }, 50)
        })
        await sleep(300)
        const began = Date.now()
        const shot = page.screenshot()
        shot.catch(() => {})
        const reader = live(t, browser, page)
        reader.task.catch(() => {})
        await sleep(500)
        await Promise.all([shot.cancel(), reader.task.cancel()])
        const took = Date.now() - began
        t.ok(took < 9000, `giving up took ${took} ms`)
        await t.until(() => page.evaluate(() => 1).catch(() => 0), "the page answers again", 20_000)
        t.is(await middles(browser, [await page.screenshot()]), ["green"])
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.covered-tab",
    "A tab behind another one still gives pictures of itself, once and live",
    ["D1"],
    ["Capture.test.ts:606", "Page.test.ts:711"],
    async (t) => {
      await t.on({ "/": plain("#f00", spinner), "/other": plain("#00f", spinner) }, async (page, browser, site) => {
        const other = await browser.newPage(`${site.origin}/other`)
        await sleep(500)
        const shots = [await page.screenshot(), await other.screenshot(), await page.screenshot()]
        const reader = live(t, browser, page)
        await come(t, reader, 10)
        await reader.task.cancel()
        t.is(await middles(browser, [...shots, reader.shots.at(-1)!]), ["red", "blue", "red", "red"])
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.live",
    "Live pictures show the page as it moves, each of the whole window, and in order",
    ["D1"],
    ["Page.test.ts:711", "Capture.test.ts:876"],
    async (t) => {
      const from = Date.now()
      await t.on(dated.replace("FROM", String(from)), async (page, browser) => {
        const reader = live(t, browser, page)
        await come(t, reader, 12)
        await reader.task.cancel()
        const shots = reader.shots.slice(0, 12)
        const looks = await look(browser, shots)
        t.is([...new Set(looks.map(({ height, width }) => `${width} by ${height}`))], ["800 by 600"], "their sizes")
        t.is(
          [...new Set(shots.map(({ height, width }) => `${width} by ${height}`))],
          ["800 by 600"],
          "the sizes it says"
        )
        const drawn = await dates(browser, shots, from)
        t.is(drawn, [...drawn].sort((a, b) => a - b), "when each was drawn")
        t.ok(new Set(drawn).size > 6, `they differ: ${drawn}`)
        const times = shots.map(({ shownAt }) => shownAt)
        t.is(times, [...times].sort((a, b) => a - b), "when each showed, as the library says")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.live-and-parts",
    "Pictures of parts taken meanwhile don't get among the live ones",
    ["D1"],
    ["Capture.test.ts:920", "Capture.test.ts:986", "Capture.test.ts:1006"],
    async (t) => {
      await t.on(quarter, async (page, browser) => {
        const reader = live(t, browser, page)
        await come(t, reader, 3)
        for (
          const part of [
            { x: 0, y: 0, width: 400, height: 300 },
            { x: 20, y: 10, width: 200, height: 150 },
            { x: 10, y: 20, width: 100, height: 100 }
          ]
        ) {
          for (let i = 0; i < 3; i++) {
            await page.screenshot(part)
            await sleep(150)
          }
        }
        await sleep(300)
        await reader.task.cancel()
        const looks = await look(browser, reader.shots, [[0.25, 0.25], [0.75, 0.75]])
        const strange = looks.map(({ at, height, width }) => [`${width} by ${height}`, ...at.map(called)].join(", "))
          .filter((one) => one !== "800 by 600, green, red")
        t.is(strange, [], `live pictures, of ${looks.length}, that show something else than the window`)
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.live-resized",
    "When the window gets another size, live pictures follow, and say the size they have",
    ["D1"],
    ["Capture.test.ts:920", "Capture.test.ts:1023", "Capture.growth.test.ts:9"],
    async (t) => {
      const chrome = await startChrome(t.chrome, ["--window-size=700,500"])
      t.after(chrome.close)
      const site = await t.site({
        "/": plain(
          "#f00",
          `${spinner}<div style="position:fixed;right:0;top:0;width:50%;height:100%;background:#0f0"></div><script>document.body.append(spinner)</script>`
        )
      })
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        const reader = live(t, browser, page)
        await come(t, reader, 3)
        const { windowId } = await tellChrome(chrome.endpoint, "Browser.getWindowForTarget", { targetId: page.id })
        for (const [width, height] of [[1100, 800], [500, 400]] as const) {
          await tellChrome(chrome.endpoint, "Browser.setWindowBounds", { windowId, bounds: { width, height } })
          const inner = await t.until(
            () => page.evaluate((w: number) => innerWidth === w ? [innerWidth, innerHeight] : undefined, width),
            "the page has the size"
          )
          await sleep(1500)
          const last = reader.shots.at(-1)!
          t.ok(Date.now() - last.got < 1000, "pictures still come")
          t.is([last.width, last.height], inner, "the size it says")
          const [shot] = await look(browser, [last], [[0.25, 0.5], [0.75, 0.5]])
          t.is([shot!.width, shot!.height, ...shot!.at.map(called)], [...inner!, "red", "green"], "the picture")
        }
        await reader.task.cancel()
      })
    }
  ),
  behaviour(
    "pictures.live-slow-reader",
    "A slow reader of live pictures gets the newest each time, and falls no further behind",
    ["D1"],
    ["Capture.test.ts:1349", "Capture.test.ts:1205"],
    async (t) => {
      const from = Date.now()
      await t.on(dated.replace("FROM", String(from)), async (page, browser) => {
        const reader = live(t, browser, page, () => sleep(500))
        await come(t, reader, 12, 20_000)
        await reader.task.cancel()
        const drawn = await dates(browser, reader.shots, from)
        const late = reader.shots.map(({ got }, i) => got - drawn[i]!)
        t.ok(Math.max(...late.slice(-4)) < 2000, `how old each was when the reader got it: ${late}`)
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.live-two-readers",
    "Two can read a page live: one leaves and the other goes on, and one who joins a page at rest gets a picture of it",
    ["D1"],
    [
      "Capture.confirm.test.ts:262",
      "Capture.picture.test.ts:187",
      "Capture.picture.test.ts:378",
      "Capture.picture.test.ts:408"
    ],
    async (t) => {
      const page = plain(
        "#f00",
        `${spinner}<script>window.rest = () => { spinner.remove(); document.body.style.background = "#00f" }</script>`
      )
      await t.on(page, async (page, browser) => {
        const first = live(t, browser, page)
        const second = live(t, browser, page)
        await Promise.all([come(t, first, 3), come(t, second, 3)])
        await first.task.cancel()
        const before = second.shots.length
        await come(t, second, before + 5)
        await page.evaluate(() => (window as any).rest())
        await sleep(1000)
        const third = live(t, browser, page)
        await come(t, third, 1)
        await second.task.cancel()
        await third.task.cancel()
        t.is(await middles(browser, [third.shots[0]!]), ["blue"], "the picture for the one who joined")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.live-again",
    "Reading live again after the last reader left begins with the page as it is now",
    ["D1"],
    ["Capture.test.ts:1512", "Capture.test.ts:1430", "Capture.picture.test.ts:484"],
    async (t) => {
      await t.on(plain("#f00"), async (page, browser) => {
        const firsts: Array<Seen> = []
        const wanted: Array<string> = []
        for (let i = 0; i < 6; i++) {
          const colour = ["red", "green", "blue"][i % 3]!
          await page.evaluate((c: string) => document.body.style.background = c === "green" ? "#0f0" : c, colour)
          await sleep(300)
          wanted.push(colour)
          const reader = live(t, browser, page)
          await come(t, reader, 1)
          firsts.push(reader.shots[0]!)
          await reader.task.cancel()
        }
        t.is(await middles(browser, firsts), wanted, "the first picture of each")
        // One goes as the next one comes.
        for (let i = 0; i < 6; i++) {
          const leaving = live(t, browser, page)
          await come(t, leaving, 1)
          const gone = leaving.task.cancel()
          const next = live(t, browser, page)
          await Promise.all([gone, come(t, next, 1)])
          const had = next.shots.length
          await page.evaluate((c: number) => document.body.style.background = c % 2 === 0 ? "#ff0" : "#fff", i)
          await come(t, next, had + 1)
          await next.task.cancel()
        }
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.live-across-pages",
    "Live pictures go on when the page goes to another site and back",
    ["D1"],
    ["Capture.confirm.test.ts:150", "Capture.confirm.test.ts:109"],
    async (t) => {
      await t.on({ "/": plain("#f00", spinner), "/next": plain("#00f", spinner) }, async (page, browser, site) => {
        const reader = live(t, browser, page)
        await come(t, reader, 3)
        const lasts: Array<Seen> = []
        for (const url of [`${site.other}/next`, `${site.origin}/`, `${site.other}/next`]) {
          await page.goto(url)
          const had = reader.shots.length
          await sleep(500)
          await come(t, reader, had + 5)
          lasts.push(reader.shots.at(-1)!)
        }
        await reader.task.cancel()
        t.is(await middles(browser, lasts), ["blue", "red", "blue"], "the newest picture on each page")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.live-page-closes",
    "When the page closes, reading it live ends, and so does waiting for its picture",
    ["D1"],
    ["Capture.test.ts:1391"],
    async (t) => {
      await t.on(plain("#f00", spinner), async (page, browser, site) => {
        const other = await browser.newPage(`${site.origin}/`)
        const reader = live(t, browser, other)
        await come(t, reader, 2)
        await other.close()
        const ended = await Promise.race([
          reader.task.then(() => "ended", (e) => e.reason),
          sleep(5000).then(() => "still reading after 5 s")
        ])
        t.ok(["ended", "page gone"].includes(ended), `the reader: ${ended}`)
        await t.fails(fresh(t, browser, other), "page gone")
        t.is(await middles(browser, [await page.screenshot()]), ["red"], "the other page")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.live-times",
    "The time on a live picture tells whether it shows the page before or after an act",
    ["D1"],
    ["Capture.test.ts:876", "Capture.test.ts:543", "Capture.test.ts:566"],
    async (t) => {
      const page = plain(
        "#f00",
        `${spinner}<button style="position:fixed;left:0;top:0" onclick="document.body.style.background='#00f'">Go</button>`
      )
      await t.on(page, async (page, browser) => {
        const reader = live(t, browser, page)
        await come(t, reader, 5)
        const began = await now(t, browser)
        await page.click("Go")
        const ended = await now(t, browser)
        await sleep(500)
        await reader.task.cancel()
        const shown = await middles(browser, reader.shots)
        const wrong = reader.shots.filter(({ shownAt }, i) =>
          shown[i] === "blue" ? shownAt < began - 50 : shownAt > ended + 100
        )
        t.ok(shown.includes("blue") && shown.includes("red"), "both show")
        t.is(
          wrong.map(({ shownAt }) => shownAt - began),
          [],
          "times, from the click on, of pictures that show the other"
        )
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.live-times-of-another-clock",
    "The times on pictures hold also where the clock of the browser's computer is wrong",
    ["D1"],
    ["Capture.test.ts:543", "Capture.picture.test.ts:148", "Change.test.ts:580"],
    async (t) => {
      const folder = mkdtempSync(join(tmpdir(), "effect-browser-port-clock-"))
      t.after(() => rmSync(folder, { recursive: true, force: true }))
      const [source, library] = [join(folder, "clock.c"), join(folder, "clock.so")]
      // What tells Chrome the time of day is a minute behind.
      writeFileSync(
        source,
        `#define _GNU_SOURCE
#include <dlfcn.h>
#include <time.h>
#include <sys/time.h>
int clock_gettime(clockid_t which, struct timespec *at) {
  static int (*real)(clockid_t, struct timespec *);
  if (!real) real = dlsym(RTLD_NEXT, "clock_gettime");
  int got = real(which, at);
  if (which == CLOCK_REALTIME) at->tv_sec -= 60;
  return got;
}
int gettimeofday(struct timeval *at, void *zone) {
  struct timespec now;
  clock_gettime(CLOCK_REALTIME, &now);
  at->tv_sec = now.tv_sec;
  at->tv_usec = now.tv_nsec / 1000;
  return 0;
}`
      )
      execFileSync("cc", ["-shared", "-fPIC", "-w", "-o", library, source, "-ldl"])
      process.env["LD_PRELOAD"] = library
      const starting = startChrome(t.chrome)
      delete process.env["LD_PRELOAD"]
      const chrome = await starting
      t.after(chrome.close)
      const site = await t.site({ "/": plain("#f00", spinner) })
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        const off = Date.now() - await page.evaluate(() => Date.now())
        t.ok(off > 50_000 && off < 70_000, `the browser's clock is ${off} ms behind`)
        const began = await now(t, browser)
        const reader = live(t, browser, page)
        await come(t, reader, 5)
        await reader.task.cancel()
        const shot = await page.screenshot()
        const ended = await now(t, browser)
        const times = [...reader.shots, shot].map(({ shownAt }) => Math.round(shownAt - began))
        t.ok(
          times.every((time) => time > -1000 && time < ended - began + 1000),
          `milliseconds since they were asked for: ${times}`
        )
      })
    }
  ),
  behaviour(
    "pictures.live-start-stalls",
    "Whoever gives up on live pictures that a far browser is slow to start isn't kept, and the next reader gets them",
    ["D1"],
    ["Capture.test.ts:1410", "Capture.test.ts:1430", "Capture.picture.test.ts:294", "Capture.picture.test.ts:352"],
    async (t) => {
      const { relay } = await troubled(t)
      const site = await t.site({ "/": plain("#0f0", spinner) })
      await t.open({ endpoint: relay.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        let release = () => {}
        const held = new Promise<void>((done) => release = done)
        relay.decide = ({ method, what }) =>
          what === "reply" && method === "Page.startScreencast" || method === "Page.screencastFrame" ? held : undefined
        const reader = live(t, browser, page)
        reader.task.catch(() => {})
        await sleep(500)
        const began = Date.now()
        await reader.task.cancel()
        const took = Date.now() - began
        t.ok(took < 15_000, `giving up took ${took} ms`)
        relay.decide = () => undefined
        release()
        const next = live(t, browser, page)
        await come(t, next, 5)
        await next.task.cancel()
        t.is(await middles(browser, [next.shots.at(-1)!]), ["green"])
      })
    }
  ),
  behaviour(
    "pictures.still",
    "Waiting until the picture is still waits out a canvas that is drawing, and ends once it stops",
    ["D1"],
    ["Capture.test.ts:743"],
    async (t) => {
      const drawing = html(
        `<canvas id=c width=300 height=300></canvas><script>const from = performance.now(); let turn = 0; const g = c.getContext("2d");
        (function draw() {
          if (performance.now() - from > 3000) { window.done = true; return }
          g.fillStyle = "hsl(" + turn++ * 7 + ",80%,40%)"; g.fillRect(0, 0, 300, 300); requestAnimationFrame(draw)
        })()</script>`
      )
      await t.on(drawing, async (page, browser) => {
        const { Page, Stillness } = browser.lib as any
        t.is(await page.evaluate(() => (window as any).done === true), false, "it still draws")
        const still = t.library === "old"
          ? browser.run(Stillness.wait(page.raw, { quiet: "400 millis" }))
          : browser.run(Page.still, page)
        await still
        t.is(await page.evaluate(() => (window as any).done === true), true, "it is done")
      }, { viewport: size })
    }
  ),
  behaviour(
    "pictures.png",
    "A picture can be had as PNG",
    ["D1"],
    ["Page.test.ts:770"],
    async (t) => {
      await t.on(plain("#0f0"), async (page, browser) => {
        const { Frame, Page } = browser.lib as any
        const data: Uint8Array = t.library === "old"
          ? (await browser.run<any>(Frame.read(page.raw, { format: "png", after: "input" }))).image.data
          : Buffer.from(
            (await browser.run<any>(Page.send("Page.captureScreenshot", { format: "png" }), page)).data,
            "base64"
          )
        t.is([...data.subarray(1, 4)], [...Buffer.from("PNG")], "how the file begins")
      }, { viewport: size })
    }
  ),
  left(
    "pictures.reuse",
    "Take a live picture of a given age in place of a new one, with checks of the age asked for",
    ["D1"],
    ["Capture.test.ts:689", "Capture.test.ts:724"],
    "an option of the old library only: the new one always takes a new picture"
  ),
  left(
    "pictures.history",
    "Keep the live pictures of the last seconds, bounded, and give them on request",
    ["D1"],
    ["Capture.test.ts:809", "Capture.test.ts:842", "Capture.test.ts:1080"],
    "the new library keeps no pictures: a program that wants them collects the stream"
  ),
  left(
    "pictures.counts",
    "Count live pictures that came, were lost or came out of order, over a stretch of time",
    ["D1"],
    ["Capture.test.ts:1105", "Capture.test.ts:1161", "Capture.test.ts:1205", "Capture.test.ts:1307"],
    "numbers about the old capture machinery, which the new library doesn't have"
  ),
  left(
    "pictures.other-options",
    "A second live reader that asks for another size or quality is refused",
    ["D1"],
    ["Capture.test.ts:1466"],
    "live pictures have no options in the new library"
  ),
  behaviour(
    "pictures.malformed",
    "A live picture that makes no sense ends the stream with an error, and the browser still answers",
    ["D1"],
    ["Capture.test.ts:501", "Capture.picture.test.ts:173"],
    async (t) => {
      const { relay } = await troubled(t)
      const site = await t.site({ "/": plain("#0f0", spinner) })
      await t.open({ endpoint: relay.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        relay.decide = ({ method, params, what }) =>
          what === "event" && method === "Page.screencastFrame"
            ? { change: { ...params, data: "no picture" } }
            : undefined
        const { task } = live(t, browser, page)
        const how = await Promise.race([
          task.then(() => "ended", () => "failed"),
          t.sleep(8000).then(() => "goes on")
        ])
        relay.decide = () => undefined
        const answer = await Promise.race([page.evaluate(() => 1 + 1), t.sleep(5000).then(() => "nothing")])
        t.is([how, answer], ["failed", 2], "how the stream ends, and what the page then answers")
      })
    }
  ),
  left(
    "pictures.identity",
    "Tell whether a picture is still the page's present one, by an id that survives copies",
    ["D1"],
    [
      "Capture.confirm.test.ts:109",
      "Capture.confirm.test.ts:181",
      "Capture.confirm.test.ts:308",
      "Capture.picture.test.ts:148",
      "Capture.model.test.ts:12"
    ],
    "an inside of the old library's reuse of live pictures"
  ),
  left(
    "pictures.no-scrollbars",
    "Hide a page's scrollbars for a while, from its next document on",
    ["D1"],
    ["Paint.test.ts:66"],
    "an option of the old library only; in the new one a command of Chrome's own does it"
  )
]
