/** Tabs, the connection to the browser, and what an address may give away. */
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type ServerResponse } from "node:http"
import { type AddressInfo, connect, createServer as createTcpServer, type Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { alone } from "../alone.ts"
import { relay, startChrome } from "../chrome.ts"
import type { Browser, Page, Task } from "../driver.ts"
import { behaviour, html, left, type Test } from "../harness.ts"

// What the tests themselves do, past both libraries

/** Chrome's own protocol over a connection of the test's own, to see and to do what neither library is asked for. */
const protocol = async (t: Test, endpoint: string) => {
  const socket = new WebSocket(endpoint)
  const waiting = new Map<number, (message: any) => void>()
  let last = 0
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(String(data))
    waiting.get(message.id)?.(message)
  })
  await new Promise<void>((done, fail) => {
    socket.addEventListener("open", () => done())
    socket.addEventListener("error", () => fail(new Error("the test's own connection failed")))
  })
  t.after(() => socket.close())
  const send = (method: string, params: object = {}, sessionId?: string) =>
    new Promise<any>((done, fail) => {
      const id = ++last
      waiting.set(id, ({ error, result }) => error === undefined ? done(result) : fail(new Error(error.message)))
      socket.send(JSON.stringify({ id, method, params, ...(sessionId !== undefined && { sessionId }) }))
    })
  return {
    send,
    /** The addresses of the open tabs, by id. */
    tabs: async (): Promise<Record<string, string>> => {
      const { targetInfos } = await send("Target.getTargets")
      return Object.fromEntries(
        targetInfos.filter(({ type }: any) => type === "page").map(({ targetId, url }: any) => [targetId, url])
      )
    },
    /** Opens a tab there, waits until it has loaded, and gives a session on it. */
    open: async (url: string): Promise<string> => {
      const { targetId } = await send("Target.createTarget", { url })
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true })
      const expression = "document.readyState + ' ' + location.href"
      await t.until(
        async () => (await send("Runtime.evaluate", { expression }, sessionId)).result.value === `complete ${url}`,
        `${url} has loaded`
      )
      return sessionId
    },
    /** A session on the tab whose address has this in it. */
    on: async (part: string): Promise<string> => {
      const { targetInfos } = await send("Target.getTargets")
      const { targetId } = targetInfos.find(({ type, url }: any) => type === "page" && url.includes(part))
      return (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId
    }
  }
}
export const running = async (t: Test, ...args: ReadonlyArray<string>) => {
  const chrome = await startChrome(t.chrome, args)
  t.after(chrome.close)
  return chrome
}
const relayed = async (t: Test, delay = 0) => {
  const chrome = await running(t)
  const between = await relay(chrome.endpoint, delay)
  t.after(between.close)
  return { chrome, between }
}
/** Bounds each act in both libraries: the old one by its option, the new one as its README says, by a timeout around it. */
const bounded = <A>(t: Test, browser: Browser, page: Page | undefined, what: Bounded, seconds = 2): Task<A> =>
  t.library === "old"
    ? browser.run(what.old(page?.raw, browser), page)
    : browser.run(browser.lib["Effect"].timeout(what.new(browser.lib, browser), `${seconds} seconds`), page)
interface Bounded {
  readonly old: (page: any, browser: Browser) => unknown
  readonly new: (lib: any, browser: Browser) => unknown
}
const withLimit = { old: { actionTimeout: "2 seconds", navigationTimeout: "2 seconds" } }
/** Whether something ends at all within so many milliseconds, and how. */
const endOf = (what: Promise<unknown>, within: number): Promise<"done" | "failed" | "goes on"> =>
  Promise.race([
    what.then(() => "done" as const, () => "failed" as const),
    new Promise<"goes on">((done) => setTimeout(() => done("goes on"), within))
  ])
/** The tabs that weren't there before, once there are so many. */
const openedSince = async (t: Test, browser: Browser, before: ReadonlyArray<Page>, many = 1) =>
  (await t.until(async () => {
    const all = (await browser.pages()).filter(({ id }) => !before.some((one) => one.id === id))
    return all.length >= many ? all : undefined
  }, `${many} new tabs`))!
interface Told {
  readonly went: string | undefined
  readonly sameDocument: boolean
  readonly at: number
}
/** What happens on a page from now on, as a program follows it. `json` is all of it as it would be stored. */
const following = async (t: Test, browser: Browser, page: Page) => {
  const { Effect, Schema, Stream } = browser.lib as any
  const events: Array<any> = []
  const keep = (event: any) => Effect.sync(() => void events.push(event))
  const task: Task<unknown> = t.library === "old"
    ? browser.run(
      Stream.runForEach(
        browser.raw.events(),
        ({ event }: any) => event.page === undefined || event.page === page.id ? keep(event) : Effect.void
      )
    )
    : browser.run(Stream.runForEach(browser.lib["Page"].events, keep), page)
  await t.sleep(100)
  return {
    task,
    all: (): ReadonlyArray<Told> =>
      events.map((event) => ({
        went: event._tag === "Navigated" ? event.url : undefined,
        sameDocument: event.sameDocument === true,
        at: Number(typeof event.at === "number" ? event.at : event.at.epochMilliseconds)
      })),
    kinds: (): ReadonlyArray<string> => events.map(({ _tag }) => _tag),
    json: () =>
      t.library === "old"
        ? JSON.stringify(events)
        : events.map((event) => Schema.encodeSync(Schema.fromJsonString(browser.lib["PageEvent"].PageEvent))(event))
          .join()
  }
}
const slow = (ms: number, body: string) => async (_: unknown, response: any) => {
  await new Promise((done) => setTimeout(done, ms))
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(body)
}

// Tabs that a page opens

const popups = [
  behaviour(
    "tabs.popup-by-click",
    "The tab that a click opens can be read right after the click, though its server is slow",
    ["A3"],
    ["Browser.test.ts:108"],
    async (t) => {
      for (const more of ["", "rel=opener"]) {
        await t.on({
          "/": html(`<a href="/next" target="_blank" ${more}>Receipt</a>`),
          "/next": slow(1200, html("<h1>Paid</h1>", "Next"))
        }, async (page, browser, site) => {
          const { Effect, Locator, Page } = browser.lib as any
          let got: ReadonlyArray<string>
          if (t.library === "new") {
            got = await browser.run(
              Effect.all([Page.url, Page.text]).pipe(
                Effect.provide(Page.layerOpenedBy(Page.click(Locator.role("link", { name: "Receipt" }))))
              ),
              page
            )
          } else {
            await page.click("Receipt")
            const popup = (await browser.pages()).at(-1)!
            await browser.run(popup.raw.ready())
            got = [await popup.url(), await popup.text()]
          }
          t.is(got[0], `${site.origin}/next`)
          t.is(got[1]?.trim(), "Paid")
        })
      }
    }
  ),
  behaviour(
    "tabs.popup-written",
    "A page can write into the window it opens, talk with it, and hear it close, as sign-in windows do",
    ["A3"],
    ["Browser.test.ts:108"],
    async (t) => {
      await t.on({
        "/": html(`<button onclick="
            const w = window.open('', 'print', 'width=400,height=300')
            w.document.write('<h1>Bill</h1><button onclick=opener.told.textContent=1>Ok</button>')
            w.document.close()">Print</button>
          <button onclick="
            const w = window.open('/sign-in', 'sign', 'width=400,height=300')
            const timer = setInterval(() => { if (w.closed) { clearInterval(timer); over.textContent = 'closed' } }, 50)">Sign in</button>
          <p id=told></p><p id=user></p><p id=over></p>
          <script>addEventListener('message', ({ data }) => { user.textContent = data })</script>`),
        "/sign-in": html(`<button onclick="opener.postMessage('Ada', '*'); window.close()">Allow</button>`)
      }, async (page, browser) => {
        const before = await browser.pages()
        await page.click("Print")
        const [bill] = await openedSince(t, browser, before)
        t.ok(await bill!.waitFor({ role: "heading", name: "Bill" }), "what the opener wrote shows")
        await bill!.click("Ok")
        await t.until(async () => (await page.text()).includes("1"), "the opener hears of the click")
        const then = await browser.pages()
        await page.click("Sign in")
        const [sign] = await openedSince(t, browser, then)
        await sign!.click("Allow").catch(() => {}) // it closes itself, see `tabs.closes-itself`
        await t.until(
          async () => /Ada\s+closed/.test(await page.text()),
          "the opener has the answer, and sees it closed"
        )
        await t.until(async () => (await browser.pages()).length === 2, "the closed one is off the list")
      })
    }
  ),
  ...([
    [
      "popup-used",
      "A window that a page opens on its own site can be filled and clicked, and shows what comes later",
      ""
    ],
    ["popup-used-other", "So can one that it opens on another site", "other"]
  ] as const).map(([id, says, where]) =>
    behaviour(
      `tabs.${id}`,
      says,
      ["A3"],
      ["Browser.test.ts:108", "Browser.test.ts:499"],
      async (t) => {
        await t.on({
          "/": html(
            `<button onclick="window.open(${
              where === "" ? "'/form'" : "location.href.replace('127.0.0.1', 'localhost') + 'form'"
            })">Script</button>
          <a href="${where === "" ? "/form" : "#"}" target="_blank" rel="opener">Link</a>`
          ),
          "/form": html(`<label>Name <input id=n></label><button onclick="
          setTimeout(() => document.body.append('Thanks, ' + n.value), 600)">Send</button>`)
        }, async (page, browser) => {
          for (const name of where === "" ? ["Script", "Link"] : ["Script"]) {
            const before = await browser.pages()
            await page.click(name)
            const [popup] = await openedSince(t, browser, before)
            await popup!.waitFor({ role: "button", name: "Send" })
            await popup!.fill({ label: "Name" }, "Ada")
            await popup!.click("Send")
            t.ok(await popup!.waitFor({ text: /Thanks, Ada/ }, { within: 5000 }), `${name}: what comes later is seen`)
          }
        })
      }
    )
  ),
  behaviour(
    "tabs.closes-itself",
    "A click that closes its own tab is told as done, or as having got there, and the other tabs go on",
    ["A3", "A9"],
    ["Browser.test.ts:224"],
    async (t) => {
      await t.on({
        "/": html(`<button onclick="window.open('/ask')">Ask</button><p>Home</p>`),
        "/ask": html(`<button onclick="navigator.sendBeacon('/yes'); window.close()">Yes</button>`),
        "/yes": ""
      }, async (page, browser, site) => {
        const before = await browser.pages()
        await page.click("Ask")
        const [ask] = await openedSince(t, browser, before)
        await ask!.waitFor({ name: "Yes" })
        const failure = await ask!.click("Yes").then(() => undefined, (e) => e)
        await t.until(() => site.seen.includes("POST /yes"), "the page noticed the click")
        t.ok(failure === undefined || failure.sent, `it says that the page may have noticed: ${failure?.message}`)
        t.ok(failure === undefined || failure.reason === "page gone", `it says why: ${failure?.reason}`)
        await t.fails(ask!.title(), "page gone")
        t.ok((await page.text()).includes("Home"), "the first tab goes on")
      })
    }
  ),
  behaviour(
    "tabs.burst",
    "Of many tabs that open at once, each is on the list, once and under its own name, and can be read",
    ["A3"],
    ["Browser.test.ts:175"],
    async (t) => {
      const site = await t.site({
        "/n": (request, response) =>
          void response.writeHead(200, { "content-type": "text/html" }).end(html(`<h1>${request.url}</h1>`))
      })
      const chrome = await running(t)
      const own = await protocol(t, chrome.endpoint)
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const before = await browser.pages()
        await Promise.all(
          Array.from(
            { length: 24 },
            (_, i) => own.send("Target.createTarget", { url: `${site.origin}/n?${i}`, background: i % 2 === 0 })
          )
        )
        const all = await openedSince(t, browser, before, 24)
        await t.sleep(300)
        t.is((await browser.pages()).length, before.length + 24)
        t.is(new Set(all.map(({ id }) => id)).size, 24, "names")
        const shown = await Promise.all(all.map(async (one) => {
          await one.waitFor({ role: "heading" }, { within: 20_000 })
          return (await one.text()).trim()
        }))
        t.is(shown.sort(), Array.from({ length: 24 }, (_, i) => `/n?${i}`).sort())
      })
    },
    { limit: 90_000 }
  ),
  behaviour(
    "tabs.burst-by-page",
    "Of the windows that one click opens in a row, each can be read",
    ["A3"],
    ["Browser.test.ts:175"],
    async (t) => {
      await t.on({
        "/": html(`<button onclick="for (let i = 0; i < 6; i++) window.open('/n?' + i)">Open all</button>`),
        "/n": (request, response) =>
          void response.writeHead(200, { "content-type": "text/html" }).end(html(`<h1>${request.url}</h1>`))
      }, async (page, browser) => {
        const before = await browser.pages()
        await page.click("Open all")
        const all = await openedSince(t, browser, before, 6)
        const shown = await Promise.all(all.map(async (one) => {
          await one.waitFor({ role: "heading" })
          return (await one.text()).trim()
        }))
        t.is(shown.sort(), Array.from({ length: 6 }, (_, i) => `/n?${i}`))
      })
    }
  ),
  behaviour(
    "tabs.one-stuck",
    "While a new tab is stuck in its own script, another one can be opened and used, and the stuck one is there later",
    ["A3"],
    ["Browser.test.ts:145"],
    async (t) => {
      await t.on({
        "/": html(`<a href="/heavy" target="_blank">Heavy</a>`),
        "/heavy": html(
          `<script>const end = Date.now() + 5000; while (Date.now() < end); navigator.sendBeacon('/through')</script><h1>Heavy</h1>`
        ),
        "/through": "",
        "/light": html("<h1>Light</h1>")
      }, async (page, browser, site) => {
        const before = await browser.pages()
        const clicking = page.click("Heavy")
        await t.until(() => site.seen.includes("GET /heavy"), "the heavy page is asked for")
        const other = await browser.newPage(`${site.other}/light`)
        t.is((await other.text()).trim(), "Light")
        t.ok(!site.seen.includes("POST /through"), "the other tab was usable while the heavy one was stuck")
        await clicking
        const heavy = (await openedSince(t, browser, before, 2)).find(({ id }) => id !== other.id)
        t.ok(await heavy!.waitFor({ role: "heading", name: "Heavy" }), "the heavy one shows in the end")
      })
    }
  ),
  behaviour(
    "tabs.cancel-click",
    "When a click is canceled while its tab opens, that tab is still on the list, once, and can be used",
    ["A3", "A9"],
    ["Browser.registration.test.ts:9"],
    async (t) => {
      await t.on({
        "/": html(`<a href="/next" target="_blank">Receipt</a>`),
        "/next": slow(700, html("<h1>Paid</h1>"))
      }, async (page, browser, site) => {
        const before = await browser.pages()
        const clicking = page.click("Receipt")
        await t.until(() => site.seen.includes("GET /next"), "the tab is on its way")
        await clicking.cancel()
        const [popup] = await openedSince(t, browser, before)
        t.ok(await popup!.waitFor({ role: "heading", name: "Paid" }), "it can be read")
        t.is((await browser.pages()).length, before.length + 1)
        t.is(site.seen.filter((one) => one === "GET /next").length, 1, "times it was opened")
      })
    }
  ),
  behaviour(
    "tabs.cancel-new",
    "When opening a tab is canceled half way, no tab stays behind, and the next one opens",
    ["A3"],
    ["Browser.registration.test.ts:46"],
    async (t) => {
      const { between, chrome } = await relayed(t)
      const own = await protocol(t, chrome.endpoint)
      await t.open({ endpoint: between.endpoint }, async (browser) => {
        const { Effect, Page } = browser.lib as any
        const count = async () => Object.keys(await own.tabs()).length
        const before = await count()
        between.delay = 150
        // The old library leaves the tab behind where it is canceled sooner.
        for (const after of t.library === "old" ? [600, 750] : [0, 200, 400, 600, 750]) {
          // A tab of the new library lasts as long as what it is provided to.
          const opening: Task<any> = t.library === "old"
            ? browser.newPage()
            : browser.run(Effect.provide(Effect.never, Page.layer))
          await t.until(async () => await count() > before, "Chrome has the tab")
          await t.sleep(after)
          await opening.cancel()
        }
        between.delay = 0
        await t.until(async () => Object.keys(await own.tabs()).length === before, "no tab is left")
        const next = await browser.newPage()
        t.is(await next.evaluate(() => 1 + 1), 2)
      })
    }
  ),
  behaviour(
    "tabs.init-popup",
    "A script that is to run first does so in every new tab, and in a popup before the popup's own scripts",
    ["A3"],
    ["Browser.test.ts:499"],
    async (t) => {
      const seen = `<script>document.title = 'mark ' + window.mark</script>`
      await t.on({
        "/": html(`<a href="/next" target="_blank">Plain</a><button onclick="window.open('/next')">Script</button>`),
        "/next": html(seen)
      }, async (page, browser, site) => {
        t.is(await (await browser.newPage(`${site.origin}/next`)).title(), "mark 7")
        for (const name of ["Plain", "Script"]) {
          const before = await browser.pages()
          await page.click(name)
          const [popup] = await openedSince(t, browser, before)
          await t.until(async () => /^mark/.test(await popup!.title()), "it has loaded")
          t.is(await popup!.title(), "mark 7", name)
        }
      }, { init: ["window.mark = 7"] })
    }
  )
]

// The list of tabs

const list = [
  behaviour(
    "tabs.list",
    "A new browser has one tab. Tabs are listed oldest first, and a closed one is gone and says so",
    ["A3"],
    ["Browser.test.ts:768", "Page.contract.test.ts:19"],
    async (t) => {
      await t.open({}, async (browser) => {
        t.is((await browser.pages()).map(({ id }) => id), [browser.page.id])
        const second = await browser.newPage()
        const third = await browser.newPage()
        t.is((await browser.pages()).map(({ id }) => id), [browser.page.id, second.id, third.id])
        await second.close()
        t.is((await browser.pages()).map(({ id }) => id), [browser.page.id, third.id])
        const uses = {
          title: () => second.title(),
          text: () => second.text(),
          press: () => second.press("Escape"),
          picture: () => second.screenshot()
        }
        const ends = await Promise.all(
          Object.entries(uses).map(async ([name, use]) => [name, (await t.fails(use())).reason])
        )
        t.is(ends, Object.keys(uses).map((name) => [name, "page gone"]))
      })
    }
  ),
  behaviour(
    "tabs.close-twice",
    "Closing a tab that has closed already is fine, or fails as gone, whether the program or the page closed it",
    ["A3"],
    ["Page.contract.test.ts:64"],
    async (t) => {
      await t.on(
        html(
          `<button onclick="window.open('/')">Open</button><script>setTimeout(() => opener && window.close(), 1500)</script>`
        ),
        async (page, browser) => {
          const own = await browser.newPage()
          await own.close()
          const before = await browser.pages()
          await page.click("Open")
          const [popup] = await openedSince(t, browser, before)
          await t.until(async () => (await browser.pages()).length === before.length, "it has closed itself")
          for (const closed of [own, popup!]) {
            const failure = await closed.close().then(() => undefined, (e) => e)
            t.ok(
              failure === undefined || failure.reason === "page gone",
              `it fails as ${failure?.reason}: ${failure?.message}`
            )
          }
        }
      )
    }
  ),
  behaviour(
    "tabs.close-all",
    "After every tab was closed, a new one can be opened",
    ["A3"],
    ["Page.contract.test.ts:19"],
    async (t) => {
      await t.on(html("<h1>One</h1>"), async (page, browser, site) => {
        await page.close()
        t.is(await browser.pages(), [])
        const next = await browser.newPage(`${site.origin}/`)
        t.is((await next.text()).trim(), "One")
      })
    }
  ),
  behaviour(
    "tabs.names",
    "A tab has the same name on every connection, also after another one was closed in between",
    ["A8"],
    ["Browser.test.ts:281"],
    async (t) => {
      const site = await t.site({ "/a": html("A"), "/b": html("B"), "/c": html("C") })
      const chrome = await running(t)
      const own = await protocol(t, chrome.endpoint)
      for (const path of ["a", "b", "c"]) await own.open(`${site.origin}/${path}`)
      const look = (close?: string) =>
        t.open({ endpoint: chrome.endpoint }, async (browser) => {
          const names = new Map<string, string>()
          for (const page of await browser.pages()) {
            const url = await page.url()
            if (!url.startsWith(site.origin)) continue
            names.set(url.slice(-1), page.id)
            if (url.endsWith(close ?? "none")) await page.close()
          }
          return Object.fromEntries([...names].sort())
        })
      const first = await look()
      t.is(Object.keys(first), ["a", "b", "c"])
      t.is(await look("b"), first)
      t.is(await look(), { a: first["a"], c: first["c"] })
    }
  ),
  behaviour(
    "tabs.behind",
    "A tab behind another goes on drawing, and takes clicks",
    ["A3"],
    ["Cdp.test.ts:328"],
    async (t) => {
      const site = await t.site({
        "/": html(`<button onclick="document.title = 'Clicked'">Go</button>
          <script>window.drawn = 0; (function tick() { window.drawn++; requestAnimationFrame(tick) })()</script>`)
      })
      const chrome = await running(t)
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const page = await browser.newPage(`${site.origin}/`)
        await browser.newPage(`${site.other}/`)
        const drawn = () => page.evaluate(() => (window as any).drawn as number)
        const before = await drawn()
        await t.until(async () => await drawn() > before + 20, "it draws")
        t.is(await page.evaluate(() => document.visibilityState), "visible")
        await page.click("Go")
        t.is(await page.title(), "Clicked")
      })
    }
  )
]

// Losing a page or a browser

/** A page stuck in a script for so long, from soon on. */
const stick = (page: Page, ms: number) =>
  page.evaluate((busy: number) => {
    setTimeout(() => {
      const end = Date.now() + busy
      while (Date.now() < end);
    }, 50)
  }, ms)
/** Gets ready to crash the tab with this in its address, as one does that runs out of memory. */
export const crasher = async (t: Test, endpoint: string, part: string) => {
  const own = await protocol(t, endpoint)
  const session = await own.on(part)
  return () => void own.send("Page.crash", {}, session).catch(() => {})
}

const losing = [
  behaviour(
    "tabs.crash",
    "When a page crashes, what waits for it fails as crashed at once, and other tabs go on",
    ["A9"],
    ["Browser.test.ts:411"],
    async (t) => {
      const site = await t.site({ "/doomed": html("<h1>Doomed</h1>"), "/other": html("<h1>Other</h1>") })
      const chrome = await running(t)
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const page = await browser.newPage(`${site.origin}/doomed`)
        const other = await browser.newPage(`${site.other}/other`)
        const waiting = page.waitFor({ name: "Never" }, { within: 20_000 })
        const running = page.evaluate(() => new Promise(() => {}))
        const crash = await crasher(t, chrome.endpoint, "/doomed")
        crash()
        await t.fails(waiting, "crashed")
        await t.fails(running)
        await t.fails(page.text(), "crashed")
        await t.fails(page.click({ x: 5, y: 5 }), "crashed")
        t.ok((await other.text()).includes("Other"), "another tab goes on")
      })
    }
  ),
  behaviour(
    "tabs.crash-listed",
    "A page that has crashed is no longer among the open tabs",
    ["A9"],
    ["Browser.test.ts:411"],
    async (t) => {
      const site = await t.site({ "/doomed": html("<h1>Doomed</h1>") })
      const chrome = await running(t)
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const page = await browser.newPage(`${site.origin}/doomed`)
        const crash = await crasher(t, chrome.endpoint, "/doomed")
        crash()
        await t.until(async () => !(await browser.pages()).some(({ id }) => id === page.id), "it is off the list", 5000)
      })
    }
  ),
  behaviour(
    "tabs.drop",
    "When the connection drops, all that waits fails as lost, and a new connection finds the pages as they were",
    ["A8", "A9"],
    ["Browser.test.ts:330"],
    async (t) => {
      const late: Array<ServerResponse> = []
      const site = await t.site({
        "/one": html("<h1>One</h1>"),
        "/two": html("<h1>Two</h1>"),
        "/late": (_, response) => void late.push(response)
      })
      const { between } = await relayed(t)
      const id = await t.open({ endpoint: between.endpoint }, async (browser) => {
        const page = await browser.newPage(`${site.origin}/one`)
        const other = await browser.newPage(`${site.other}/two`)
        await stick(page, 3000)
        await t.sleep(200)
        const reading = page.text()
        const waiting = other.waitFor({ name: "Never" }, { within: 20_000 })
        const going = other.goto(`${site.other}/late`)
        await t.until(() => site.seen.includes("GET /late"), "it is on its way")
        between.drop()
        await browser.lost
        await t.fails(reading, "browser lost")
        await t.fails(going, "browser lost")
        await t.fails(waiting, "browser lost")
        for (
          const use of [
            () => page.text(),
            () => page.click("One"),
            () => page.goto("about:blank"),
            () => browser.newPage()
          ]
        ) {
          await t.fails(use(), "browser lost")
        }
        return page.id
      })
      for (const response of late) response.end()
      await t.open({ endpoint: between.endpoint }, async (browser) => {
        const again = (await browser.pages()).find((one) => one.id === id)
        t.ok(again !== undefined, "the page is there under its name")
        t.is((await again!.text()).trim(), "One")
      })
    }
  ),
  behaviour(
    "tabs.drop-in-goto",
    "When the connection drops after a page was asked for, the failure says that this may have had its effect",
    ["A8", "A9"],
    ["Browser.test.ts:330"],
    async (t) => {
      const site = await t.site({ "/order": () => {} })
      const { between } = await relayed(t)
      await t.open({ endpoint: between.endpoint }, async (browser) => {
        const going = browser.page.goto(`${site.origin}/order`)
        await t.until(() => site.seen.includes("GET /order"), "the site has the request")
        between.drop()
        t.ok((await t.fails(going, "browser lost")).sent, "it says that something may have noticed")
      })
    }
  ),
  behaviour(
    "tabs.goto-answer-lost",
    "When a site takes the request for a page and drops the line without an answer, the failure says that this may have had its effect",
    ["A7"],
    ["Failures.test.ts:139", "Browser.test.ts:330"],
    async (t) => {
      const site = await t.site({ "/order": (_, response) => void response.destroy() })
      await t.open({}, async ({ page }) => {
        const failure = await t.fails(page.goto(`${site.origin}/order`))
        t.ok(site.seen.includes("GET /order"), "the site has the request")
        t.ok(failure.sent, "it says that something may have noticed")
      })
    }
  ),
  behaviour(
    "tabs.drop-in-click",
    "When the connection drops while a page handles a click, the failure says that the page may have noticed",
    ["A8", "A9"],
    ["Browser.test.ts:330", "Failures.test.ts:139"],
    async (t) => {
      const site = await t.site({
        "/": html(`<button onclick="
          const asked = new XMLHttpRequest(); asked.open('POST', '/order', false); asked.send()">Order</button>`),
        "/order": slow(3000, "")
      })
      const { between } = await relayed(t)
      await t.open({ endpoint: between.endpoint }, async (browser) => {
        const page = await browser.newPage(`${site.origin}/`)
        const clicking = page.click("Order")
        await t.until(() => site.seen.includes("POST /order"), "the page has the click")
        between.drop()
        const failure = await t.fails(clicking, "browser lost")
        t.ok(failure.sent, "it says that the page may have noticed")
        t.ok(!(await t.fails(page.click("Order"), "browser lost")).sent, "the next one can't have")
      })
    }
  ),
  behaviour(
    "tabs.after-end",
    "A page that is used after its browser was ended says that the browser is gone",
    ["A9"],
    ["Browser.test.ts:281"],
    async (t) => {
      const site = await t.site({ "/": html("<h1>One</h1><button>Go</button>") })
      const kept = await t.open({}, async (browser) => {
        await browser.page.goto(`${site.origin}/`)
        return { browser, page: browser.page, waiting: browser.page.waitFor({ name: "Never" }, { within: 30_000 }) }
      })
      const { browser, page, waiting } = kept
      const uses: Record<string, () => Promise<unknown>> = {
        "what waited": () => waiting,
        "a read": () => page.text(),
        "a click": () => page.click("Go"),
        "a script": () => page.evaluate(() => 1),
        "a new tab": () => browser.newPage(),
        "going somewhere": () => page.goto(`${site.origin}/`)
      }
      const ends = await Promise.all(Object.entries(uses).map(async ([name, use]) => [name, await endOf(use(), 5000)]))
      t.is(ends, Object.keys(uses).map((name) => [name, "failed"]))
      t.is(await endOf(browser.lost, 5000), "done", "waiting for its loss")
    }
  ),
  behaviour(
    "tabs.followers-end",
    "Who follows what happens on a page is told when the page or the browser is gone, and doesn't wait for ever",
    ["A9", "A10"],
    ["Timeline.test.ts:117", "TestPage.contract.test.ts:361"],
    async (t) => {
      const site = await t.site({ "/one": html("<h1>One</h1>"), "/two": html("<h1>Two</h1>") })
      const { between } = await relayed(t)
      await t.open({ endpoint: between.endpoint }, async (browser) => {
        const page = await browser.newPage(`${site.origin}/one`)
        const other = await browser.newPage(`${site.other}/two`)
        const { Effect, Frame, Page, Stream } = browser.lib as any
        const pictures = (of: Page): Task<unknown> =>
          t.library === "old"
            ? browser.run(
              Effect.scoped(Effect.flatMap(Frame.capture(of.raw), ({ stream }: any) => Stream.runDrain(stream)))
            )
            : browser.run(Stream.runDrain(Page.screencast), of)
        const seen = pictures(page)
        const seenOther = pictures(other)
        const events = await following(t, browser, other)
        await t.sleep(300)
        await page.close()
        t.is(await endOf(seen, 5000), "failed", "the pictures of a closed page")
        between.drop()
        t.is(await endOf(seenOther, 5000), "failed", "the pictures once the browser is lost")
        const hears = async () => await endOf(events.task, 100) !== "goes on" || events.kinds().includes("Disconnected")
        await t.until(hears, "who follows the events hears that the browser is lost", 5000)
      })
    }
  ),
  behaviour(
    "tabs.beforeunload",
    "A page that asks before it lets go doesn't keep a program from leaving it, closing it, or ending",
    ["A3", "A9"],
    ["Browser.test.ts:784"],
    async (t) => {
      const asks = html(
        `<input aria-label=Note><script>addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = 'x' })</script>`
      )
      const site = await t.site({ "/": asks, "/next": html("<h1>Next</h1>") })
      const ending = t.open({}, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        await page.fill("Note", "typed") // Chrome asks only where a person did something
        await page.goto(`${site.origin}/next`)
        t.is((await page.text()).trim(), "Next")
        const other = await browser.newPage(`${site.origin}/`)
        await other.fill("Note", "typed")
        await other.close()
        t.is((await browser.pages()).length, 1)
        await page.goto(`${site.origin}/`)
        await page.fill("Note", "typed")
      })
      const how = await endOf(ending, 25_000)
      if (how === "failed") await ending
      t.is(how, "done", "the program")
    }
  )
]

// The connection

/** A server that takes connections and never answers, and counts those that are still open. */
const silent = async (t: Test) => {
  const open = new Set<Socket>()
  let taken = 0
  const server = createTcpServer((socket) => {
    taken++
    open.add(socket)
    socket.on("data", () => {})
    socket.on("error", () => {})
    socket.on("close", () => open.delete(socket))
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()))
  t.after(() => {
    for (const socket of open) socket.destroy()
    server.close()
  })
  return { host: `127.0.0.1:${(server.address() as AddressInfo).port}`, open, taken: () => taken }
}
/** One that opens a WebSocket and then says nothing, as a browser that hangs. */
const mute = async (t: Test) => {
  const open = new Set<Socket>()
  const server = createServer()
  server.on("upgrade", (request, socket) => {
    const accept = createHash("sha1").update(
      `${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`
    ).digest("base64")
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
    )
    open.add(socket as Socket)
    socket.on("error", () => {})
    // A close frame is answered by closing, as any server does. The rest is not.
    socket.on("data", (chunk: Buffer) => {
      if ((chunk[0]! & 15) === 8) socket.end(Buffer.from([0x88, 0]))
    })
    socket.on("close", () => open.delete(socket as Socket))
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()))
  t.after(() => {
    for (const socket of open) socket.destroy()
    server.close()
  })
  return { host: `127.0.0.1:${(server.address() as AddressInfo).port}`, open }
}
/** Connecting with a limit of the program's: the old library's option, or a timeout around all of it. */
const connecting = (t: Test, endpoint: string, seconds = 3): Promise<unknown> => {
  if (t.library === "old") return t.open({ endpoint, old: { connectTimeout: `${seconds} seconds` } }, async () => {})
  return bringNew().then(({ Browser, Effect, FetchHttpClient }) =>
    Effect.runPromise(Effect.void.pipe(
      Effect.provide(Browser.layerUrl(endpoint)),
      Effect.provide(FetchHttpClient.layer),
      Effect.timeout(`${seconds} seconds`)
    ))
  )
}
/** The new library as a program has it, for what comes before there is a browser. */
/** Hands on to Chrome whoever has the key in a header, and nobody else. */
const locked = async (t: Test, endpoint: string, key: string): Promise<string> => {
  const to = new URL(endpoint)
  const open = new Set<{ readonly destroy: () => unknown }>()
  const server = createServer((_, response) => void response.writeHead(401).end())
  server.on("upgrade", (request, client) => {
    if (request.headers["x-key"] !== key) {
      return void client.end("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n")
    }
    const chrome = connect(Number(to.port), to.hostname)
    for (const [one, other] of [[client, chrome], [chrome, client]] as const) {
      open.add(one)
      one.on("error", () => {})
      one.on("close", () => other.destroy())
      one.pipe(other)
    }
    chrome.write(
      `GET ${to.pathname} HTTP/1.1\r\nHost: ${to.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
        `Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${request.headers["sec-websocket-key"]}\r\n\r\n`
    )
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()))
  t.after(() => {
    for (const one of open) one.destroy()
    server.close()
  })
  return `ws://127.0.0.1:${(server.address() as AddressInfo).port}${to.pathname}`
}
const bringNew = async (): Promise<any> => ({
  ...await import("effect-browser"),
  Effect: await import("effect/Effect"),
  Layer: await import("effect/Layer"),
  Redacted: await import("effect/Redacted"),
  ...await import("effect/http")
})
const textsOf = (error: any): string => {
  const raw = error?.raw ?? error
  const json = (value: unknown) => {
    try {
      return JSON.stringify(value) ?? ""
    } catch {
      return ""
    }
  }
  return [error?.message, String(error), error?.stack, raw?.message, String(raw), raw?.stack, json(raw)].join("\n")
}

const connection = [
  behaviour(
    "tabs.leaves-running",
    "A program that ends leaves a Chrome that ran before it, and the tabs that were there, as they are",
    ["A8"],
    ["Connector.test.ts:53"],
    async (t) => {
      const site = await t.site({ "/mine": html("<input id=i>"), "/its": html("<h1>Its</h1>") })
      const chrome = await running(t)
      const own = await protocol(t, chrome.endpoint)
      const mine = await own.open(`${site.origin}/mine`)
      await own.send("Runtime.evaluate", { expression: "i.value = 'half written'" }, mine)
      const http = `http://${new URL(chrome.endpoint).host}`
      for (const endpoint of [chrome.endpoint, http]) {
        await t.open({ endpoint }, async (browser) => {
          const page = await browser.newPage(`${site.origin}/its`)
          t.is((await page.text()).trim(), "Its", endpoint)
        })
      }
      const { result } = await own.send("Runtime.evaluate", { expression: "i.value" }, mine)
      t.is(result.value, "half written")
      t.ok(Object.values(await own.tabs()).includes(`${site.origin}/mine`), "the tab is there")
    }
  ),
  behaviour(
    "tabs.second-connection",
    "Two connections can read one page, and once the first has gone the other goes on, in later documents too",
    ["A8"],
    ["Cdp.test.ts:356", "Connection.test.ts:19"],
    async (t) => {
      const site = await t.site({ "/one": html("<h1>One</h1>"), "/two": html("<h1>Two</h1>") })
      const chrome = await running(t)
      const own = await protocol(t, chrome.endpoint)
      await own.open(`${site.origin}/one`)
      const that = async (browser: Browser) => {
        for (const page of await browser.pages()) if ((await page.url()).endsWith("/one")) return page
        throw new Error("the page isn't there")
      }
      let leave = () => {}
      const stays = new Promise<void>((done) => leave = done)
      let here = () => {}
      const first = new Promise<void>((done) => here = done)
      const earlier = t.open({ endpoint: chrome.endpoint }, async (browser) => {
        t.is((await (await that(browser)).text()).trim(), "One")
        here()
        await stays
      })
      await Promise.race([first, earlier])
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const page = await that(browser)
        t.is((await page.text()).trim(), "One")
        leave()
        await earlier
        await page.goto(`${site.origin}/two`)
        t.is((await page.text()).trim(), "Two")
        t.ok((await page.outline()).includes("Two"), "the outline")
      })
    }
  ),
  behaviour(
    "tabs.never-answers",
    "Connecting to a browser that never answers ends when the program's time is up, and leaves no connection open",
    ["A8"],
    ["Failures.test.ts:51", "Connector.test.ts:116", "Connector.test.ts:152"],
    async (t) => {
      const quiet = await silent(t)
      const still = await mute(t)
      for (
        const [endpoint, open] of [
          [`http://${quiet.host}`, quiet.open],
          [`ws://${quiet.host}/devtools/browser/1`, quiet.open],
          [`ws://${still.host}/devtools/browser/1`, still.open]
        ] as const
      ) {
        t.is(await endOf(connecting(t, endpoint), 15_000), "failed", endpoint)
        await t.until(() => open.size === 0, `the connection to ${endpoint} is closed`, 5000)
      }
    }
  ),
  behaviour(
    "tabs.connect-secret",
    "When connecting fails, the error says where, and none of its words has the address's password or key",
    ["A8", "A9"],
    ["Failures.test.ts:92", "Connector.test.ts:204"],
    async (t) => {
      const server = createServer((_, response) => void response.writeHead(401).end())
      server.on("upgrade", (_, socket) => void socket.end("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n"))
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()))
      t.after(() => server.close())
      const { port } = server.address() as AddressInfo
      const secret = "sk-0123456789abcdef"
      const wrong: Array<string> = []
      for (const where of [`127.0.0.1:${port}`, "127.0.0.1:1"]) {
        for (
          const endpoint of [
            `http://${where}/?signingKey=${secret}`,
            `http://user:${secret}@${where}/`,
            `ws://${where}/?signingKey=${secret}`,
            `ws://user:${secret}@${where}/`,
            `ws://${where}/devtools/browser/${secret}`,
            `wss//${where}/?signingKey=${secret}`
          ]
        ) {
          const error = await t.fails(t.open({ endpoint }, async () => {}))
          if (textsOf(error).includes(secret)) wrong.push(endpoint.replace(secret, "…"))
        }
      }
      t.is(wrong, [], "the addresses that show")
    }
  ),
  behaviour(
    "tabs.connect-with-key",
    "An http address with a key in it, or with a path, reaches the browser behind it",
    ["A8"],
    ["Failures.test.ts:92", "Connector.test.ts:53"],
    async (t) => {
      const chrome = await running(t)
      const asked: Array<string> = []
      const server = createServer((request, response) => {
        asked.push(`${request.url}`)
        const isIn = request.url!.includes("token=abc") || request.headers.authorization === `Basic ${btoa("me:abc")}`
        if (!isIn || !request.url!.includes("/json/version")) return void response.writeHead(401).end()
        response.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({ webSocketDebuggerUrl: chrome.endpoint })
        )
      })
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()))
      t.after(() => server.close())
      const host = `127.0.0.1:${(server.address() as AddressInfo).port}`
      const wrong: Array<string> = []
      for (
        const endpoint of [`http://${host}/?token=abc`, `http://${host}/browsers/7?token=abc`, `http://me:abc@${host}`]
      ) {
        asked.length = 0
        await t.open({ endpoint }, async (browser) => {
          t.is(await browser.page.evaluate(() => 1 + 1), 2)
        }).catch((e) =>
          wrong.push(
            `${endpoint.replace(host, "host")} asked for ${asked.join() || "nothing"}: ${e.message.slice(0, 200)}`
          )
        )
      }
      t.is(wrong, [], "the addresses that don't work")
    }
  ),
  behaviour(
    "tabs.stalled",
    "While the connection stalls, whatever a program bounds ends in time, and it works again once the connection does",
    ["A8", "A9"],
    ["Cdp.test.ts:76", "Browser.cookies.test.ts:8", "Failures.test.ts:68"],
    async (t) => {
      const site = await t.site({ "/": html(`<h1>One</h1><button onclick="document.title += '!'">Go</button>`) })
      const { between } = await relayed(t)
      await t.open({ endpoint: between.endpoint, ...withLimit }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        between.pause()
        const ways: Record<string, Bounded> = {
          "reading": { old: (raw, { lib }) => lib["Text"].read(raw), new: ({ Page }) => Page.text },
          "a script": {
            old: (raw, { lib }) => raw.read(() => 1, { arg: null, result: lib["Schema"].Number }),
            new: ({ Page, Schema }) => Page.evaluate(Schema.Number, () => 1)
          },
          "a click": { old: (raw) => raw.click({ x: 5, y: 60 }), new: ({ Page }) => Page.click({ x: 5, y: 60 }) },
          "scrolling": { old: (raw) => raw.scroll({ dy: 10 }), new: ({ Page }) => Page.scroll({ y: 10 }) },
          "going": { old: (raw) => raw.goto(`${site.origin}/`), new: ({ Page }) => Page.goto(`${site.origin}/`) },
          "a picture": {
            old: (raw, { lib }) => lib["Frame"].read(raw, { maxAge: 0 }),
            new: ({ Page }) => Page.screenshot
          },
          "cookies": {
            old: (_, { raw }) => raw.hasCookie({ name: "missing", url: "https://example.test" }),
            new: ({ Page }) => Page.send("Storage.getCookies")
          }
        }
        const ends = await Promise.all(
          Object.entries(ways).map(async ([name, how]) => {
            const failure = bounded(t, browser, page, how).then(() => "done", (e) => e.reason)
            return [name, await Promise.race([failure, t.sleep(20_000).then(() => "goes on")])]
          })
        )
        between.resume()
        // The old library's page is busy for one while it waits for another.
        t.is(
          ends.map(([name, how]) => [name, how === "busy" ? "timeout" : how]),
          Object.keys(ways).map((name) => [name, "timeout"])
        )
        t.ok(await page.waitFor({ role: "heading", name: "One" }), "it can be read again")
      })
    },
    { limit: 90_000 }
  ),
  behaviour(
    "tabs.stalled-end",
    "A program that has a tab open ends, though the connection to its browser has stalled for good",
    ["A2", "A8"],
    ["Connector.test.ts:116", "Cdp.test.ts:76"],
    async (t) => {
      const { between } = await relayed(t)
      const program = t.open({ endpoint: between.endpoint, ...withLimit }, async (browser) => {
        await browser.newPage()
        between.pause()
      })
      t.is(await endOf(program, 50_000), "done", "the program") // the old library takes half a minute
    },
    { limit: 80_000 }
  ),
  behaviour(
    "tabs.busy-picture",
    "A picture of a page that is stuck ends in time where it is bounded, and the page can be used after",
    ["A9"],
    ["Failures.test.ts:68"],
    async (t) => {
      await t.on(
        html(`<h1>Busy</h1><button onclick="document.title = 'Clicked'">Go</button>`),
        async (page, browser) => {
          await stick(page, 5000)
          await t.sleep(200)
          const failure = await t.fails(bounded(t, browser, page, {
            old: (raw, { lib }) => lib["Frame"].read(raw, { maxAge: 0 }),
            new: ({ Page }) => Page.screenshot
          }))
          t.is(failure.reason, "timeout")
          await t.until(() => page.click("Go").then(() => true, () => false), "it takes a click again")
          t.is(await page.title(), "Clicked")
          t.ok((await page.screenshot()).data.length > 500, "a picture")
        },
        withLimit
      )
    }
  )
]

// What pictures leave behind

const pictures = [
  behaviour(
    "tabs.own-size",
    "In a Chrome of a size of its own, a page keeps that size, and clicks and scrolls go by it",
    ["A8"],
    ["Cdp.test.ts:50"],
    async (t) => {
      const site = await t.site({
        "/": html(
          `<div style="height:5000px">Tall</div><button style="position:fixed;right:0;bottom:0" onclick="document.title = 'Clicked'">Corner</button>`
        )
      })
      const chrome = await running(t, "--window-size=1000,700")
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        const size = () => page.evaluate(() => [innerWidth, innerHeight])
        const before = await size()
        t.is(before[0], 1000, "the width of the window")
        await page.click("Corner")
        t.is(await page.title(), "Clicked")
        await page.scroll({ y: before[1]! })
        await t.until(async () => await page.evaluate(() => scrollY) === before[1], "it scrolled by one view")
        await page.screenshot()
        t.is(await size(), before)
      })
    }
  ),
  behaviour(
    "tabs.part-unseen",
    "Pictures of parts change nothing that the page can see: its size, its screen, and how it is drawn",
    ["A8"],
    ["Cdp.test.ts:225", "Cdp.test.ts:268"],
    async (t) => {
      const site = await t.site({
        "/": html(`<div style="height:2000px;background:linear-gradient(90deg,white,navy)"><h1>View</h1></div>
          <script>window.sizes = 0; addEventListener('resize', () => window.sizes++)</script>`)
      })
      const chrome = await running(t)
      const own = await protocol(t, chrome.endpoint)
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        // As a hosted browser does, whose own session gives each page a screen.
        const session = await own.on(site.origin)
        await own.send("Emulation.setDeviceMetricsOverride", {
          width: 0,
          height: 0,
          deviceScaleFactor: 0,
          mobile: false,
          screenWidth: 1600,
          screenHeight: 900
        }, session)
        const sees = () =>
          page.evaluate(
            () => [
              innerWidth,
              innerHeight,
              screen.width,
              screen.height,
              matchMedia("(device-width: 1600px)").matches,
              devicePixelRatio,
              scrollY,
              (window as any).sizes
            ]
          )
        const whole = async () => (await own.send("Page.captureScreenshot", { format: "png" }, session)).data
        await page.screenshot()
        const before = await sees()
        t.is(before.slice(2, 5), [1600, 900, true], "the screen given to it")
        const drawn = await whole()
        await page.screenshot({ x: 10, y: 10, width: 160, height: 90 })
        await Promise.all([
          page.screenshot({ x: 10, y: 10, width: 200, height: 100 }),
          page.screenshot({ x: 300, y: 50, width: 120, height: 300 })
        ])
        t.is(await sees(), before, "what the page sees")
        t.ok(await whole() === drawn, "the whole picture is the same")
      })
    }
  ),
  behaviour(
    "tabs.part-not-live",
    "A picture of a part doesn't show up among the pictures of the page live, which go on",
    ["A8"],
    ["Cdp.test.ts:166"],
    async (t) => {
      const moving = html(`<canvas id=c width=300 height=300></canvas><script>const g = c.getContext('2d');
        (function f(t) { g.fillStyle = 'hsl(' + (t / 5 % 360) + ',80%,50%)'; g.fillRect(0, 0, 300, 300); requestAnimationFrame(f) })(0)</script>`)
      for (const body of [moving, html("<h1>Still</h1>")]) {
        await t.on(body, async (page, browser) => {
          const { Effect, Frame, Page, Stream } = browser.lib as any
          const sizes: Array<string> = []
          const keep = (shot: any) => Effect.sync(() => void sizes.push(jpegSize(shot.data)))
          const task: Task<unknown> = t.library === "old"
            ? browser.run(
              Effect.scoped(
                Effect.flatMap(Frame.capture(page.raw), ({ stream }: any) => Stream.runForEach(stream, keep))
              )
            )
            : browser.run(Stream.runForEach(Page.screencast, keep), page)
          await t.until(() => sizes.length > 0, "a picture")
          const [whole] = sizes
          for (let i = 0; i < 6; i++) {
            await page.screenshot({ x: 5, y: 5, width: 160, height: 90 })
            await t.sleep(150)
          }
          const many = sizes.length
          await t.sleep(600)
          if (body === moving) t.ok(sizes.length > many, "they go on")
          t.is([...new Set(sizes)], [whole], "the sizes")
          await task.cancel()
        })
      }
    }
  )
]
/** Width and height, as a JPEG's own header says. */
const jpegSize = (data: Uint8Array): string => {
  for (let at = 2; at < data.length;) {
    const marker = data[at + 1]!
    if (marker >= 0xc0 && marker <= 0xc3) {
      return `${data[at + 7]! * 256 + data[at + 8]!}x${data[at + 5]! * 256 + data[at + 6]!}`
    }
    at += 2 + data[at + 2]! * 256 + data[at + 3]!
  }
  return "none"
}

// Addresses

const bases = [
  "token",
  "access_token",
  "id_token",
  "Refresh-Token",
  "X-Amz-Signature",
  "X-Amz-Credential",
  "X-Amz-Security-Token",
  "X-Goog-Signature",
  "sig",
  "signature",
  "api_key",
  "apiKey",
  "client_secret",
  "password",
  "passcode",
  "pwd",
  "PHPSESSID",
  "session_id",
  "jwt",
  "auth",
  "bearer",
  "code_verifier",
  "client_assertion",
  "SAMLResponse",
  "SAMLart",
  "otp",
  "totp"
]
const kinds = [
  "verification",
  "otp",
  "mfa",
  "reset",
  "confirmation",
  "activation",
  "sms",
  "auth",
  "access",
  "signing",
  "license",
  "client",
  "encryption"
]
const secrets = [...bases, ...kinds.flatMap((kind) => [`${kind}_code`, `${kind}-key`, `${kind}Code`])]
const harmless = [
  "ticker",
  "q",
  "page",
  "sort",
  "lang",
  "id",
  "symbol",
  "ref",
  "keyword",
  "zipcode",
  "promo_code",
  "country-code",
  "productCode",
  "sort_key",
  "publicKey",
  "state",
  "view",
  "author",
  "sessions",
  "ticket_id"
]
const either = ["code", "key", "session", "sid", "ticket", "Code", "KEY"]

const addresses = [
  behaviour(
    "tabs.address-secrets",
    "What is stored of a page's moves goes without passwords, tokens and codes, wherever they stand, and keeps all that is harmless",
    ["A9"],
    ["Browser.test.ts:683", "Browser.test.ts:742"],
    async (t) => {
      let n = 0
      const links: Array<{ readonly href: string; readonly hides: string | undefined; readonly keeps: string }> = []
      const add = (href: string, hides: string | undefined, keeps: string) => {
        links.push({ href: href.replace("?", `?n=n${links.length}n&`), hides, keeps })
      }
      const made = () => `Zq7${(++n).toString(36)}xV${(n * 7919).toString(36)}mPw4Kt9`.padEnd(20, "Hd3")
      for (const name of secrets) {
        const secret = `hush${++n}hush`
        add(`/a?x=1&${name}=${secret}&y=keep${n}`, secret, `keep${n}`)
      }
      for (const name of either) {
        const secret = made()
        add(`/b?${name}=${secret}&y=keep${n}`, secret, `keep${n}`)
        add(`/c?${name}=BTC${++n}`, undefined, `BTC${n}`)
      }
      for (const name of harmless) add(`/d?${name}=plain${++n}`, undefined, `plain${n}`)
      for (
        const [before, after] of [
          ["/?f=keep#access_token=", "&state=on"],
          ["/?f=keep#/inbox?token=", "&g=on"],
          ["/cart;jsessionid=", "?p=keep"],
          ["/?a=keep&a=2&password=", ""],
          ["/keep?api%5Fkey=", ""]
        ] as const
      ) {
        const secret = `hush${++n}hush1234`
        add(`${before}${secret}${after}`, secret, "keep")
      }
      await t.on(html("<h1>One</h1>"), async (page, browser) => {
        const events = await following(t, browser, page)
        await page.evaluate(async (all: ReadonlyArray<string>) => {
          for (const one of all) {
            history.pushState({}, "", one)
            await new Promise((done) => setTimeout(done, 5))
          }
        }, links.map(({ href }) => href))
        await t.until(() => events.json().includes(`n${links.length - 1}n`), "the last move is told")
        const told = events.json().match(/"url":"[^"]*"/g) ?? []
        const wrong = links.flatMap(({ hides, href, keeps }, i) => {
          const one = told.find((one) => one.includes(`n${i}n`)) ?? ""
          if (hides !== undefined && one.includes(hides)) return [`shows ${href}`]
          return one.includes(keeps) ? [] : [`has lost ${keeps} of ${href}: ${one}`]
        })
        t.is(wrong, [])
      })
    }
  ),
  behaviour(
    "tabs.address-failed",
    "When an address doesn't load, the error says where it was to go, without the address's password or token",
    ["A9"],
    ["Failures.test.ts:92", "Browser.test.ts:683"],
    async (t) => {
      const secret = "hush0123456789hush"
      await t.on(html("<h1>One</h1>"), async (page) => {
        for (
          const address of [
            `http://127.0.0.1:1/keep?access_token=${secret}`,
            `http://ada:${secret}@127.0.0.1:1/keep`,
            `http://127.0.0.1:1/keep#id_token=${secret}`
          ]
        ) {
          const failure = await t.fails(page.goto(address), "not loaded")
          t.ok(!textsOf(failure).includes(secret), `it shows the secret of ${address}: ${failure.message}`)
          t.ok(failure.message.includes("127.0.0.1:1"), `it says where: ${failure.message}`)
        }
        t.is(await page.evaluate(() => 1 + 1), 2)
      })
    }
  ),
  behaviour(
    "tabs.moves",
    "Each move of a page is told once, in order: to a new document, or within it, and stored without its tokens",
    ["A9", "A10"],
    ["Browser.test.ts:445"],
    async (t) => {
      await t.on({
        "/": html("Start"),
        "/form": html(`<a href="#there">There</a><p id=there>Form</p>`),
        "/next": html("<h1>Next</h1>")
      }, async (page, browser, site) => {
        const events = await following(t, browser, page)
        await page.goto(`${site.origin}/form`)
        await page.click("There")
        await page.evaluate(() => history.pushState({}, "", "/form?ticker=ETH&access_token=s3cret#top"))
        await page.goto(`${site.origin}/next`)
        const moves = () => events.all().filter(({ went }) => went !== undefined)
        await t.until(() => moves().at(-1)?.went === `${site.origin}/next`, "the last move is told")
        t.is(moves().map(({ sameDocument, went }) => [new URL(went!).pathname, sameDocument]), [
          ["/form", false],
          ["/form", true],
          ["/form", true],
          ["/next", false]
        ])
        t.ok(events.json().includes("ticker=ETH"), "what is stored has the address")
        t.ok(!events.json().includes("s3cret"), "what is stored has no token")
      })
    }
  )
]

// Clocks

const clocks = [
  behaviour(
    "tabs.clock-back",
    "When the computer's clock is set back an hour, waits end as before, and what happens stays in order",
    ["A10"],
    ["Clock.test.ts:56", "Clock.test.ts:101"],
    alone("tabs", "tabs.clock-back", async (t) => {
      await t.on({
        "/": html(`<button onclick="setTimeout(() => document.body.append('Done'), 400)">Go</button>`),
        "/next": html(`<h1>Next</h1>`)
      }, async (page, browser, site) => {
        const events = await following(t, browser, page)
        await page.click("Go")
        const now = Date.now
        t.after(() => {
          Date.now = now
        })
        Date.now = () => now() - 3_600_000
        await page.click("Go")
        t.ok(await page.waitFor({ text: /Done/ }), "a wait ends")
        t.ok(!await page.waitFor({ name: "Never" }, { within: 500 }), "a wait for nothing does too")
        await page.goto(`${site.origin}/next`)
        t.is((await page.text()).trim(), "Next")
        await t.until(() => events.all().some(({ went }) => went?.endsWith("/next")), "the move is told")
        Date.now = now
        const at = events.all().map((event) => event.at)
        t.is(
          at.filter((one, i) => i > 0 && one < at[i - 1]! - 1000).length,
          0,
          "events that are told as before the one they followed"
        )
      }, { patience: 3000 })
    })
  ),
  behaviour(
    "tabs.test-clock",
    "A test whose clock stands still can drive a real Chrome: no act waits for that clock",
    ["A10"],
    ["Clock.test.ts:252"],
    async (t) => {
      await t.on(
        html(
          `<label>Amount <input id=amount></label><button onclick="document.title = 'Sent ' + amount.value">Send</button><div style="height:3000px"></div>`
        ),
        async (page, browser, site) => {
          const { Effect, Page, Locator } = browser.lib as any
          const TestClock = t.library === "old"
            ? (await import(new URL("node_modules/effect/dist/testing/index.js", oldRoot()).href)).TestClock
            : await import("effect/testing/TestClock")
          const still = (effect: any) => browser.run(Effect.provide(effect, TestClock.layer()), page)
          const [amount] = await page.find({ label: "Amount" })
          const [send] = await page.find({ role: "button", name: "Send" })
          const { raw } = page
          const steps: ReadonlyArray<readonly [string, any]> = t.library === "old"
            ? [
              ["fill", raw.type("12", { into: amount!.handle })],
              ["click", raw.click(send!.handle)],
              ["scroll", raw.scroll({ dy: 200 })],
              ["goto", raw.goto(`${site.origin}/`)]
            ]
            : [
              ["fill", Page.fill(Locator.label("Amount"), "12")],
              ["click", Page.click(Locator.role("button", { name: "Send" }))],
              ["scroll", Page.scroll({ y: 200 })],
              ["goto", Page.goto(`${site.origin}/`)]
            ]
          const ends: Array<string> = []
          for (const [name, step] of steps) {
            const task = still(step)
            const how = await endOf(task, 8000)
            ends.push(`${name} ${how}`)
            if (how === "goes on") await endOf(task.cancel(), 3000)
            if (name === "click") t.is(await page.title(), "Sent 12")
          }
          t.is(ends, ["fill done", "click done", "scroll done", "goto done"])
        }
      )
    },
    { limit: 90_000 }
  )
]
const oldRoot = () =>
  `file://${process.env["PORT_OLD"] ?? fileURLToPath(new URL("../../../../port-old", import.meta.url))}/`

const bundled = behaviour(
  "tabs.bundled",
  "A program works after a bundler has shortened it and kept the names of its functions",
  ["A1"],
  ["Bundle.test.ts:100"],
  async (t) => {
    const site = await t.site({
      "/": html(`<label>Name <input id=n></label><button onclick="document.title = 'Hi ' + n.value">Greet</button>`)
    })
    const folder = mkdtempSync(join(tmpdir(), "effect-browser-port-bundle-"))
    t.after(() => rmSync(folder, { recursive: true, force: true }))
    const here = fileURLToPath(new URL("../", import.meta.url))
    const old = fileURLToPath(oldRoot())
    const entry = join(folder, "program.ts")
    const at = (path: string) => JSON.stringify(t.library === "old" ? join(old, path) : join(here, path))
    writeFileSync(
      entry,
      t.library === "old" ?
        `
      import { Effect, Schema } from ${at("node_modules/effect/dist/index.js")}
      import * as Chromium from ${at("packages/chromium/dist/Chromium.mjs")}
      import { Snapshot } from ${at("packages/browser/dist/index.mjs")}
      const [executablePath, address] = process.argv.slice(2)
      const title = await Effect.runPromise(Effect.scoped(Effect.gen(function*() {
        const page = yield* (yield* Chromium.make({ executablePath })).firstPage
        yield* page.goto(address)
        const [name] = yield* Snapshot.find(page, { name: "Name" })
        yield* page.type("Ada", { into: name.ref })
        const [greet] = yield* Snapshot.find(page, { name: "Greet" })
        yield* page.click(greet.ref)
        const { value } = yield* page.read((more) => { return document.title + more }, { arg: "!", result: Schema.String })
        return value + " " + (yield* Snapshot.read(page)).text.includes("Greet")
      })))
      console.log("TITLE " + title)` :
        `
      import * as Effect from "effect/Effect"
      import * as Layer from "effect/Layer"
      import * as ChildProcess from "effect/process/ChildProcess"
      import * as Schema from "effect/Schema"
      import { NodeServices } from "@effect/platform-node"
      import { Chromium } from "@effect-browser/chromium"
      import { Locator, Outline, Page } from "effect-browser"
      const [chrome, address] = process.argv.slice(2)
      process.env.CHROMIUM_PATH = chrome
      const started = Layer.unwrap(Effect.map(Chromium.headless, (command) =>
        Chromium.layerCommand(ChildProcess.make(command.command, [...command.args, "--no-sandbox"]))))
      const title = await Effect.runPromise(Effect.gen(function*() {
        yield* Page.goto(address)
        yield* Page.fill(Locator.label("Name"), "Ada")
        yield* Page.click(Locator.role("button", { name: "Greet" }))
        const value = yield* Page.evaluate(Schema.String, (more) => { return document.title + more }, "!")
        return value + " " + Outline.format(yield* Page.outline).includes("Greet")
      }).pipe(Effect.provide(started), Effect.provide(NodeServices.layer)))
      console.log("TITLE " + title)`
    )
    const { build } = await import(new URL("node_modules/esbuild/lib/main.js", oldRoot()).href)
      .catch(() => import(new URL("packages/browser/node_modules/esbuild/lib/main.js", oldRoot()).href))
    for (const minify of [false, true]) {
      const file = join(folder, `out-${minify}.mjs`)
      await build({
        entryPoints: [entry],
        outfile: file,
        bundle: true,
        platform: "node",
        format: "esm",
        keepNames: true,
        minify,
        logLevel: "silent",
        external: ["happy-dom"],
        // The new library from its source, as its packages may not be built.
        ...(t.library === "new" && { conditions: ["bun"] }),
        // As for a program that has it installed: Playwright brings files that it reads beside its own.
        plugins: [{
          name: "playwright",
          setup: (build: any) =>
            build.onResolve({ filter: /^playwright-core$/ }, () => ({
              path: join(old, "node_modules/playwright-core/index.mjs"),
              external: true
            }))
        }],
        nodePaths: [join(here, "../node_modules"), join(here, "../../node_modules")],
        banner: {
          js: "import { createRequire as __made } from 'node:module'; const require = __made(import.meta.url);"
        }
      })
      const said = await new Promise<string>((done) => {
        const child = spawn("node", ["--no-warnings", file, t.chrome, `${site.origin}/`])
        let all = ""
        child.stdout.on("data", (chunk) => all += chunk)
        child.stderr.on("data", (chunk) => all += chunk)
        child.on("exit", () => done(all))
        t.after(() => child.kill("SIGKILL"))
      })
      t.ok(
        said.includes("TITLE Hi Ada! true"),
        `minify ${minify}: ${
          said.split("\n").filter((line) => /Error|Couldn't|TITLE|_tag|message/.test(line)).map((line) =>
            line.slice(0, 300)
          ).join("; ").slice(0, 900) || said.slice(0, 300)
        }`
      )
    }
  },
  { limit: 60_000 }
)

const listed = [
  left("tabs.session-end", "A loss at the hosted session's known end is told as that, and announced before", ["A8"], [
    "Browser.test.ts:384"
  ], "only the old library is told when a session ends; in the new one the provider's failure is the loss's cause"),
  left("tabs.documents", "A picture says which document it shows", ["A10"], [
    "Browser.test.ts:445",
    "Connection.test.ts:19"
  ], "a number that only the old library's data has"),
  left(
    "tabs.dialog-lost",
    "If answering a dialog fails, only that page is closed",
    ["A9"],
    ["Browser.test.ts:784"],
    "needs a fault planted in the library's own connection"
  ),
  left(
    "tabs.connect-limits",
    "A limit for connecting that makes no sense is refused",
    ["A8"],
    ["Connector.test.ts:14"],
    "the new library has no such option: time is the program's"
  ),
  behaviour(
    "tabs.own-connector",
    "A program can connect with a key in a header, and no error shows the key",
    ["A8"],
    ["Connector.test.ts:53", "Connector.test.ts:245", "Connector.test.ts:307", "Connector.test.ts:365"],
    async (t) => {
      const [right, wrong] = ["made-up-key-right", "made-up-key-wrong"]
      const site = await t.site({ "/": html("Here", "Reached") })
      const chrome = await running(t)
      const endpoint = await locked(t, chrome.endpoint, right)
      const reach = async (key: string): Promise<unknown> => {
        const headers = { "x-key": key }
        if (t.library === "old") {
          return t.open({ endpoint, old: { headers } }, async ({ page }) => {
            await page.goto(`${site.origin}/`)
            return page.title()
          })
        }
        const { Browser, Effect, Layer, Page } = await bringNew()
        const Socket: any = await import("effect/socket/Socket")
        const { NodeSocket }: any = await import("@effect/platform-node")
        const provider = Layer.provide(
          Socket.layerWebSocket(endpoint, { headers }),
          NodeSocket.layerWebSocketConstructor
        )
        return Effect.runPromise(
          Effect.andThen(Page.goto(`${site.origin}/`), Page.title).pipe(
            Effect.provide(Browser.layer.pipe(Layer.provide(provider))),
            Effect.timeout("15 seconds")
          )
        )
      }
      t.is(await reach(right), "Reached")
      const error = await reach(wrong).then(() => undefined, (error) => error)
      t.ok(error !== undefined, "a wrong key gets in")
      t.ok(!textsOf(error).includes(wrong), `the error shows the key: ${textsOf(error).slice(0, 300)}`)
    }
  ),
  left("tabs.workers", "It connects from a Cloudflare worker", ["A8"], [
    "Connector.test.ts:39",
    "Connector.test.ts:192",
    "Bundle.test.ts:77"
  ], "needs that runtime"),
  left("tabs.capture-clock", "Live pictures of a long capture are timed anew as clocks drift", ["A10"], [
    "Clock.test.ts:221",
    "Calibration.test.ts:230"
  ], "needs an hour, or the library's own clock"),
  left("tabs.pixel-ratio", "On a screen of double density, live pictures have the page's size", ["A8"], [
    "Cdp.test.ts:128"
  ], "belongs with pictures"),
  left(
    "tabs.event-replay",
    "Events of the past can be read again from a place in them, and one who lags is told",
    ["A10"],
    ["Timeline.test.ts:10", "Timeline.test.ts:43", "Timeline.test.ts:147"],
    "the new library keeps no past events, and its stream for the present has no bound to lag behind"
  ),
  left(
    "tabs.waits-registration",
    "If a tab that a click opens can't be followed, the click fails and says that it was done",
    ["A3"],
    ["Browser.test.ts:224"],
    "needs a fault planted in the library's own connection"
  )
]

export default [...popups, ...list, ...losing, ...connection, ...pictures, ...addresses, ...clocks, bundled, ...listed]
