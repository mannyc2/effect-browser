/** Walk: recording what was done on a page, and doing it again on a page that is another one by now. */
import type { IncomingMessage, ServerResponse } from "node:http"
import type { Browser, Failure, Page } from "../driver.ts"
import { behaviour, html, left, type Test } from "../harness.ts"
import { crasher, running } from "./tabs.ts"

const features = ["G5"]
type Run = (t: Test) => Promise<void>
const walk = (id: string, says: string, from: ReadonlyArray<string>, run: Run) =>
  behaviour(`walk.${id}`, says, features, from, run, { limit: 90_000 })

// A small web that changes between the recording and the replay

/** What has changed since. */
type Turn =
  | "none"
  | "reorder"
  | "banner"
  | "below"
  | "elsewhere"
  | "slow"
  | "covered"
  | "renamed"
  | "removed"
  | "added"
  | "as cards"

const says = (truth: string) => `onclick="document.body.dataset.truth = '${truth}'"`
/** What `removed` and `added` do to a list, and `reorder`. */
const list = <A>(
  turn: Turn,
  items: ReadonlyArray<A>,
  without: (item: A) => A | undefined,
  added: A
): ReadonlyArray<A> =>
  turn === "removed"
    ? items.map(without).filter((item) => item !== undefined)
    : turn === "added"
    ? [added, ...items]
    : turn === "reorder"
    ? [...items.slice(-1), ...items.slice(0, -1)] // so that even the one in the middle has another place
    : items

const coins: ReadonlyArray<readonly [string, string]> = [["BTC", "$97,000"], ["ETH", "$3,105"], ["SOL", "$180"]]
const stories: ReadonlyArray<readonly [string, string, string]> = [
  ["mine", "Miners move", "Miners moved south."],
  ["fed", "Fed holds rates", "Rates stay where they were."],
  ["cup", "Cup goes north", "The north won the cup."]
]
const found: ReadonlyArray<readonly [string, string]> = [
  ["bitcoin-history", "A history of money"],
  ["bitcoin-price", "Bitcoin price today"],
  ["bitcoin-mine", "How mining works"]
]

/** The main part of each page. `ranked` numbers the rows, so that a row's own words change with its place. */
const parts: Record<string, (turn: Turn, query: URLSearchParams) => readonly [truth: string, main: string]> = {
  "/": () => [
    "home",
    `<h1>Portal</h1><form action="/search"><label>Search <input name="q"></label> <button>Go</button></form>`
  ],
  "/markets": (turn) => ["markets", markets(turn, false)],
  "/ranked": (turn) => ["ranked", markets(turn, true)],
  "/news": (turn) => {
    const [box, title] = turn === "as cards" ? ["div", "h3"] : ["article", "h2"]
    const items = list<readonly [string, string, string]>(turn, stories, (one) => one[0] === "mine" ? one : undefined, [
      "new",
      "Exchange opens",
      "A venue."
    ])
    return [
      "news",
      `<h1>News</h1>${
        items.map(([id, name, text]) =>
          `<${box}><${title}>${name}</${title}><p>${text}</p><a href="/article?id=${id}">Read more</a></${box}>`
        ).join("")
      }`
    ]
  },
  "/search": (turn, query) => [
    `search:${query.get("q")}`,
    `<h1>Results</h1><ul>${
      list<readonly [string, string]>(turn, found, (one) => one[0] === "bitcoin-price" ? undefined : one, [
        "bitcoin-guide",
        "Bitcoin guide"
      ]).map((
        [id, name]
      ) => `<li><a href="/article?id=${id}">${name}</a></li>`).join("")
    }</ul>`
  ],
  "/article": (_, query) => [`article:${query.get("id")}`, `<h1>Article</h1><p>${query.get("id")}</p>`],
  "/buy": (_, query) => [`buy:${query.get("coin")}`, `<h1>Buy ${query.get("coin")}</h1>`],
  // Only a heading says whose button it is.
  "/shop": (turn) => {
    const product = (name: string, isSold = false) =>
      `<h2>${name}</h2><p>${isSold ? "Out of stock" : "In stock"}</p>${
        isSold ? "" : `<button ${says(`cart:${name}`)}>Add to cart</button>`
      }`
    const isGone = turn === "removed"
    return [
      "shop",
      `${turn === "added" ? product("Green cap") : ""}${product("Blue shirt", isGone)}${
        isGone ? product("Red mug") : ""
      }`
    ]
  },
  "/team": (turn) => [
    "team",
    `<h1>Team</h1><ul>${
      list(turn, ["Alice", "Bob"], (name) => name === "Bob" ? undefined : name, "Carol").map((name) =>
        `<li>${name} <button ${says(`removed:${name}`)}>Remove</button></li>`
      ).join("")
    }</ul>`
  ],
  // Only a press on what is drawn at 225 to 375 by 290 to 350 counts.
  "/game": () => [
    "spins:0",
    `<h1>Game</h1><canvas width="600" height="400"></canvas><script>
      const canvas = document.querySelector("canvas"), g = canvas.getContext("2d")
      let spins = 0
      g.fillStyle = "#c33"; g.fillRect(225, 290, 150, 60)
      canvas.addEventListener("click", (event) => {
        const box = canvas.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top
        document.body.dataset.truth = x > 225 && x < 375 && y > 290 && y < 350 ? "spins:" + ++spins : "missed"
      })</script>`
  ],
  "/signin": (turn) => {
    const field = (name: string, id: string, type = "text") =>
      `<p><label>${name} <input id="${id}" type="${type}" oninput="tell()"></label></p>`
    return [
      "signin",
      `<h1>Sign in</h1><form onsubmit="return false">${field("Username", "u")}${
        turn === "added" ? field("Company", "c") : ""
      }${field("Password", "p", turn === "as cards" ? "text" : "password")}<button>Sign in</button></form><script>
      const tell = () => document.body.dataset.truth =
        ["signin", u.value, p.value.length, window.c?.value.length ?? 0].join(":")</script>`
    ]
  }
}
const markets = (turn: Turn, isRanked: boolean) => {
  const rows = list<readonly [string, string]>(
    turn,
    coins,
    (one) => one[0] === "ETH" ? ["Wrapped ETH", "$3,090"] : one,
    ["USDT", "$1.00"]
  )
  const buy = (coin: string) => `<a href="/buy?coin=${encodeURIComponent(coin)}">Buy</a>`
  return `<h1>Markets</h1>${
    turn === "as cards"
      ? `<ul>${
        rows.map(([coin, price]) => `<li><strong>${coin}</strong> <span>${price}</span> ${buy(coin)}</li>`).join("")
      }</ul>`
      : `<table><thead><tr>${
        isRanked ? "<th>#</th>" : ""
      }<th>Coin</th><th>Price</th><th>Trade</th></tr></thead><tbody>${
        rows.map(([coin, price], i) =>
          `<tr>${isRanked ? `<td>${i + 1}</td>` : ""}<td>${coin}</td><td>${price}</td><td>${buy(coin)}</td></tr>`
        ).join("")
      }</tbody></table>`
  }`
}
const whole = (turn: Turn, path: string, query: URLSearchParams) => {
  const [truth, main] = parts[path]!(turn, query)
  const isRenamed = turn === "renamed"
  const nav = `<nav><a href="/markets">${isRenamed ? "Prices" : "Markets"}</a> <a href="/news">News</a></nav>`
  return `<!doctype html><title>${path}</title><body data-truth="${truth}" style="margin:0;font:16px sans-serif${
    turn === "slow" ? ";visibility:hidden" : ""
  }">${turn === "slow" ? `<script>setTimeout(() => document.body.style.visibility = "visible", 2000)</script>` : ""}${
    turn === "banner" ? `<div style="height:210px">Breaking: a banner</div>` : ""
  }${nav}${turn === "below" ? `<div style="height:1500px"></div>` : ""}<main>${main}</main>${
    turn === "covered"
      ? `<div role="dialog" aria-label="Cookies" style="position:fixed;inset:0;background:#0008"><button>Accept all</button></div>`
      : ""
  }</body>`
}

/** What is done, and what the page then says of itself. */
interface Journey {
  readonly ends: string
  readonly go: (page: Page, url: (path: string) => string) => Promise<unknown>
  readonly texts?: Record<string, string>
}
const nth = async (page: Page, role: string, name: string, i: number) => (await page.find({ role, name }))[i]!
const journeys = {
  buy: {
    ends: "buy:ETH",
    go: async (page, url) => {
      await page.goto(url("/"))
      await page.click({ role: "link", name: "Markets" })
      await page.waitFor({ role: "heading", name: "Markets" })
      await page.click(await nth(page, "link", "Buy", 1))
    }
  },
  ranked: {
    ends: "buy:ETH",
    go: async (page, url) => {
      await page.goto(url("/ranked"))
      await page.click(await nth(page, "link", "Buy", 1))
    }
  },
  read: {
    ends: "article:fed",
    go: async (page, url) => {
      await page.goto(url("/news"))
      await page.click(await nth(page, "link", "Read more", 1))
    }
  },
  search: {
    ends: "article:bitcoin-price",
    texts: { Search: "bitcoin" },
    go: async (page, url) => {
      await page.goto(url("/"))
      await page.fill({ label: "Search" }, "bitcoin")
      await page.press("Enter")
      await page.click({ role: "link", name: "Bitcoin price today" })
    }
  },
  cart: {
    ends: "cart:Blue shirt",
    go: async (page, url) => {
      await page.goto(url("/shop"))
      await page.click({ role: "button", name: "Add to cart" })
    }
  },
  team: {
    ends: "removed:Bob",
    go: async (page, url) => {
      await page.goto(url("/team"))
      await page.click(await nth(page, "button", "Remove", 1))
    }
  },
  game: {
    ends: "spins:1",
    go: async (page, url) => {
      await page.goto(url("/game"))
      const { x, y } = await page.evaluate(() => {
        const { x, y } = document.querySelector("canvas")!.getBoundingClientRect()
        return { x, y }
      })
      await page.click({ x: x + 300, y: y + 320 })
    }
  },
  signin: {
    ends: "signin:alice:7:0",
    texts: { Username: "alice", Password: "hunter2" },
    go: async (page, url) => {
      await page.goto(url("/signin"))
      await page.fill({ label: "Username" }, "alice")
      await page.fill({ label: "Password" }, "hunter2")
    }
  }
} satisfies Record<string, Journey>

const truth = (page: Page) => page.evaluate(() => document.body.dataset["truth"] ?? "").catch(() => "")
const portal = async (t: Test) => {
  const now: { turn: Turn } = { turn: "none" }
  const answer = (path: string) => ({ url = "/" }: IncomingMessage, response: ServerResponse) => {
    const { searchParams } = new URL(url, "http://portal")
    if (now.turn === "elsewhere" && !searchParams.has("moved")) {
      searchParams.set("moved", "yes")
      return void response.writeHead(302, { location: `${path}?${searchParams}` }).end()
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(whole(now.turn, path, searchParams))
  }
  const site = await t.site(Object.fromEntries(Object.keys(parts).map((path) => [path, answer(path)])))
  return { now, site, url: (path: string) => site.origin + path }
}
const recorded = async (t: Test, browser: Browser, url: (path: string) => string, { ends, go }: Journey) =>
  browser.record(async (page) => {
    await go(page, url)
    await t.until(async () => await truth(page) === ends, `the recording ends at ${ends}`)
  })

/** Records each of these, and does it again once the pages have changed: it should end in the same place. */
const goesOn = (turn: Turn, ...names: ReadonlyArray<keyof typeof journeys>): Run => async (t) => {
  const { now, url } = await portal(t)
  await t.open({}, async (browser) => {
    for (const name of names) {
      const journey: Journey = journeys[name]
      now.turn = "none"
      const kept = await recorded(t, browser, url, journey)
      now.turn = turn
      const end = await browser.replay(await browser.newPage(), kept, { texts: journey.texts ?? {} }).catch((error) => {
        throw new Error(`${name}: ${error.message}`)
      })
      await t.until(async () => await truth(end) === journey.ends, `${name} ends at ${journey.ends}`, 6000)
    }
  })
}
/** The same where it has to stop, before it does something else. Nothing may have been sent, and the page is as `stays` says. */
const stops =
  (turn: Turn, reasons: ReadonlyArray<Failure["reason"]>, stays: Partial<Record<keyof typeof journeys, string>>): Run =>
  async (t) => {
    const { now, url } = await portal(t)
    await t.open({}, async (browser) => {
      for (const [name, stay] of Object.entries(stays)) {
        const journey: Journey = journeys[name as keyof typeof journeys]
        now.turn = "none"
        const kept = await recorded(t, browser, url, journey)
        now.turn = turn
        const tab = await browser.newPage()
        const failure = await browser.replay(tab, kept, { texts: journey.texts ?? {} }).then(
          async () => new Error(`${name} went on, to ${await truth(tab)}`),
          (error: Failure) => error
        )
        if (!("reason" in failure)) throw failure
        t.ok(reasons.includes(failure.reason), `${name}: it stops as ${reasons.join(" or ")}, not ${failure.reason}`)
        t.is(failure.sent, false, `${name}: whether something was sent`)
        await t.sleep(300)
        t.is(await truth(tab), stay, `${name}: what the page says`)
      }
    })
  }

/** A site for a walk of its own. Whatever is done there is told to it, and `did` gives what since the last time. */
export const lab = async (
  t: Test,
  pages: (state: any) => Record<string, string | ((response: ServerResponse) => unknown)>
) => {
  const state: any = {}
  const site = await t.site(Object.fromEntries(
    Object.keys(pages(state)).map((path) => [path, (_, response) => {
      const page = pages(state)[path]!
      if (typeof page === "function") return void page(response)
      response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(
        html(`<script>const did = (what) => fetch("/did/" + what, { method: "POST" })</script>${page}`)
      )
    }])
  ))
  let before = 0
  const did = () => site.seen.slice(before).filter((one) => one.startsWith("POST /did/")).map((one) => one.slice(10))
  return {
    state,
    site,
    did,
    /** From now on `did` counts anew. */
    anew: () => {
      before = site.seen.length
    }
  }
}
export const button = (name: string, does = `did('${name}')`) => `<p><button onclick="${does}">${name}</button></p>`
/** What the old library is told that a step is to bring about. The new one takes it from the act itself. */
const expecting = (t: Test, kept: string, i: number, expect: object): string => {
  if (t.library === "new") return kept
  const { from, plan } = JSON.parse(kept)
  plan.steps[i].expect = expect
  return JSON.stringify({ from, plan })
}

const recording = [
  walk(
    "recorded",
    "Records each act that worked, in order, and leaves out those that failed",
    ["Walk.test.ts:254"],
    async (t) => {
      const { anew, did, site } = await lab(t, () => ({
        "/": `<h1>Lab</h1>${button("One")}<p><button disabled>Never</button></p>${button("Two")}
          <p><input aria-label="Field" onkeydown="did('key-' + event.key)"></p>`
      }))
      await t.open({ patience: 500 }, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click("One")
          await t.fails(page.click("Never"))
          await page.click("Two")
          await page.click({ label: "Field" })
          await page.press("Escape")
          await t.until(() => did().length === 3, "all is done")
        })
        anew()
        await browser.replay(await browser.newPage(), kept)
        await t.until(() => did().length === 3, "it is done again", 3000)
        t.is(did(), ["One", "Two", "key-Escape"], "what is done again")
      })
    }
  ),
  walk(
    "recorded-long",
    "Keeps every act of a long recording, however much the page did meanwhile",
    ["Walk.test.ts:434"],
    async (t) => {
      const { anew, did, site } = await lab(t, () => ({
        "/": `<h1>Lab</h1><p id="news">0</p><p><input aria-label="Field" onkeydown="did('key')"></p>
          <script>setInterval(() => { news.textContent = Number(news.textContent) + 1; history.replaceState(0, "", "#" + news.textContent) }, 100)</script>`
      }))
      await t.open({}, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click({ label: "Field" })
          for (let i = 0; i < 25; i++) await page.press("Shift")
          await t.until(() => did().length === 25, "all is done")
        })
        anew()
        await browser.replay(await browser.newPage(), kept)
        await t.until(() => did().length === 25, "all is done again", 3000)
      })
    }
  ),
  walk(
    "typed-not-kept",
    "Never keeps what was typed: the program gives it again when the walk is replayed",
    ["Walk.test.ts:284", "Walk.test.ts:579"],
    async (t) => {
      const { url } = await portal(t)
      await t.open({}, async (browser) => {
        const kept = await recorded(t, browser, url, journeys.signin)
        t.ok(!kept.includes("alice"), "what was typed isn't in it")
      })
    }
  ),
  walk(
    "secret-not-kept",
    "Never keeps a password that was typed, and takes it from the program when the walk is replayed",
    ["Walk.test.ts:284", "Walk.test.ts:652"],
    async (t) => {
      const { url } = await portal(t)
      await t.open({}, async (browser) => {
        const kept = await recorded(t, browser, url, journeys.signin)
        t.ok(!kept.includes("hunter2"), "the password isn't in it")
        const end = await browser.replay(await browser.newPage(), kept, {
          texts: { Username: "bob", Password: "other" }
        })
        await t.until(async () => await truth(end) === "signin:bob:5:0", "both fields have the new texts", 3000)
      })
    }
  ),
  walk(
    "saved",
    "Refuses a kept walk that makes no sense, before it does anything",
    ["Walk.test.ts:293", "Walk.steps.test.ts:289"],
    async (t) => {
      const { site, url } = await portal(t)
      await t.open({}, async (browser) => {
        const kept = await recorded(t, browser, url, journeys.team)
        t.ok(kept.includes(`"_tag":"Click"`), "it has a click")
        const tab = await browser.newPage()
        const before = site.seen.length
        await t.fails(browser.replay(tab, kept.replace(`"_tag":"Click"`, `"_tag":"Dance"`)))
        t.is(site.seen.slice(before), [], "what it did")
      })
    }
  )
]

const changed = [
  walk(
    "replayed",
    "Does a recorded walk again and ends in the same place",
    ["Walk.test.ts:652"],
    goesOn("none", "buy", "search", "signin")
  ),
  walk(
    "order",
    "Finds the same thing whatever order the page has by now",
    ["Walk.test.ts:88", "Walk.test.ts:652"],
    goesOn("reorder", "buy", "read", "search", "team")
  ),
  walk(
    "order-numbered",
    "Finds a row whose number in the list is another one by now",
    ["Walk.test.ts:652"],
    goesOn("reorder", "ranked")
  ),
  walk(
    "moved",
    "Finds things that are lower on the page now, or out of view",
    ["Walk.test.ts:652"],
    async (t) => {
      await goesOn("banner", "buy", "search", "signin")(t)
      await goesOn("below", "buy", "search", "signin")(t)
    }
  ),
  walk(
    "moved-address",
    "Finds things on a page that has another address now",
    ["Walk.test.ts:652"],
    goesOn("elsewhere", "buy", "read")
  ),
  walk(
    "slow",
    "Waits for a page that shows nothing for its first seconds",
    ["Walk.test.ts:652"],
    goesOn("slow", "read", "signin")
  ),
  walk(
    "added",
    "Finds the right one where a new one like it was put before it",
    ["Walk.test.ts:652"],
    goesOn("added", "buy", "read", "search", "team")
  ),
  walk(
    "added-field",
    "Fills in a form that has got one more field since",
    ["Walk.test.ts:652"],
    goesOn("added", "signin")
  ),
  walk(
    "added-by-heading",
    "Finds the right one where only the heading over each says which it is, and a new one was put before it",
    ["Walk.test.ts:652"],
    goesOn("added", "cart")
  ),
  walk(
    "as-cards",
    "Finds the same thing where a table's rows have become cards, or a list has other elements",
    ["Walk.test.ts:652"],
    goesOn("as cards", "buy", "read")
  ),
  walk(
    "covered",
    "Presses nothing while something covers it, and says so",
    ["Walk.test.ts:652"],
    stops("covered", ["not usable"], { buy: "home", team: "team", game: "spins:0" })
  ),
  walk(
    "renamed",
    "Stops where what it looks for is called something else now, and says that it is missing",
    ["Walk.test.ts:652", "Walk.test.ts:166"],
    stops("renamed", ["not found"], { buy: "home" })
  ),
  walk(
    "gone",
    "Stops where the thing itself has gone and only one like it is left, such as another row's button",
    ["Walk.test.ts:111", "Walk.test.ts:144", "Walk.test.ts:652"],
    stops("removed", ["not found", "refused"], { buy: "markets", read: "news", search: "search:bitcoin", team: "team" })
  ),
  walk(
    "gone-by-heading",
    "Stops where the thing itself has gone, and what is left like it is under another heading, such as another product's button",
    ["Walk.test.ts:652"],
    stops("removed", ["not found", "refused"], { cart: "shop" })
  ),
  ...([
    [
      "row",
      "the words beside it",
      (what: string, does: string) => `<li>${what} <button onclick="${does}">Remove</button></li>`
    ],
    [
      "name",
      "its own name",
      (what: string, does: string) => `<li><button onclick="${does}">Remove ${what}</button></li>`
    ]
  ] as const).map(([id, where, item]) =>
    walk(
      `gone-long-${id}`,
      `Stops where the thing itself has gone, and what is left like it differs only at the end of ${where}`,
      ["Walk.test.ts:111", "Walk.test.ts:144"],
      async (t) => {
        const long = "the quarterly report about sales in the northern and the southern regions"
        const { anew, did, site, state } = await lab(t, (state) => ({
          "/": `<h1>Reports</h1><ul>${state.isGone === true ? "" : item(`${long}, 2024`, "did('old')")}${
            item(`${long}, 2025`, "did('new')")
          }</ul>`
        }))
        await t.open({ patience: 1000 }, async (browser) => {
          const kept = await browser.record(async (page) => {
            await page.goto(site.origin)
            await page.click((await page.find({ role: "button", name: /^Remove/ }))[0]!)
            await t.until(() => did().length === 1, "it is done")
          })
          t.is(did(), ["old"], "what the recording did")
          state.isGone = true
          anew()
          const outcome = await browser.replay(await browser.newPage(), kept).then(() => "went on", () => "stopped")
          await t.sleep(300)
          t.is([outcome, did()], ["stopped", []], "what the replay did")
        })
      }
    )
  ),
  walk(
    "password",
    "Never types a password into a field that shows it by now",
    ["Walk.test.ts:652"],
    async (t) => {
      const { now, url } = await portal(t)
      await t.open({}, async (browser) => {
        const kept = await recorded(t, browser, url, journeys.signin)
        now.turn = "as cards"
        const tab = await browser.newPage()
        await t.fails(browser.replay(tab, kept, { texts: journeys.signin.texts }), "not usable", "not found", "refused")
        t.is(await truth(tab), "signin:alice:0:0", "what the page has")
      })
    }
  ),
  walk(
    "canvas",
    "Presses the same place in a canvas, wherever the canvas is by now",
    ["Walk.test.ts:652"],
    async (t) => {
      await goesOn("banner", "game")(t)
      await goesOn("below", "game")(t)
    }
  ),
  walk(
    "twice",
    "Stops where there are two that fit equally, and says so, rather than take the first",
    ["Walk.test.ts:126", "Walk.test.ts:652"],
    async (t) => {
      const { anew, did, site, state } = await lab(t, (state) => ({
        "/": `<h1>Lab</h1>${button("Send")}${state.two === true ? button("Send") : ""}`
      }))
      await t.open({}, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click("Send")
        })
        await t.until(() => did().length === 1, "it is done")
        state.two = true
        anew()
        const failure = await t.fails(browser.replay(await browser.newPage(), kept), "ambiguous")
        t.is(failure.sent, false, "whether something was sent")
        t.is(did(), [], "what it did")
      })
    }
  ),
  walk(
    "exact-first",
    "Takes the one whose surroundings read as they did over one that only has the same words somewhere",
    ["Walk.test.ts:158"],
    async (t) => {
      const { anew, did, site, state } = await lab(t, (state) => ({
        "/": `<h1>Lab</h1><ul>${
          state.more === true ? `<li>ETH today <button onclick="did('other')">Buy</button></li>` : ""
        }<li>ETH <button onclick="did('meant')">Buy</button></li></ul>`
      }))
      await t.open({}, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click("Buy")
        })
        await t.until(() => did().length === 1, "it is done")
        state.more = true
        anew()
        await browser.replay(await browser.newPage(), kept)
        await t.until(() => did().length === 1, "it is done again", 3000)
        t.is(did(), ["meant"], "which it was")
      })
    }
  )
]

/** Two fields, and the page puts the cursor in one of them by itself. */
const fields = (state: any) => ({
  "/": `<h1>Keys</h1>${
    ["First", "Second"].map((name) => `<p><input aria-label="${name}" oninput="did('${name}-' + this.value)"></p>`)
      .join("")
  }<script>document.querySelector("[aria-label=${state.first === true ? "First" : "Second"}]").focus()</script>`
})
const byCursor = async (
  t: Test,
  use: (browser: Browser, kept: string, did: () => ReadonlyArray<string>) => Promise<void>
) => {
  const { anew, did, site, state } = await lab(t, fields)
  await t.open({ patience: 2000 }, async (browser) => {
    const kept = await browser.record(async (page) => {
      await page.goto(site.origin)
      await page.type("a")
      await t.until(() => did().length === 1, "it is done")
    })
    t.is(did(), ["Second-a"], "what the recording did")
    state.first = true
    anew()
    await use(browser, kept, did)
  })
}

const input = [
  walk(
    "focus",
    "Types into the field that was typed into, wherever the cursor is now",
    ["Walk.test.ts:453"],
    (t) =>
      byCursor(t, async (browser, kept, did) => {
        await browser.replay(await browser.newPage(), kept, { texts: { Second: "a" } })
        await t.until(() => did().length === 1, "it is done again", 3000)
        t.is(did(), ["Second-a"], "what the replay did")
      })
  ),
  walk(
    "focus-safe",
    "Never types into another field than the recorded one, though the cursor is there now",
    ["Walk.test.ts:453", "Walk.test.ts:652"],
    (t) =>
      byCursor(t, async (browser, kept, did) => {
        const failure = await browser.replay(await browser.newPage(), kept, { texts: { Second: "a" } }).then(
          () => undefined,
          (error: Failure) => error
        )
        t.ok(failure === undefined || failure.reason === "refused", `it stopped: ${failure?.message}`)
        await t.sleep(300)
        t.is(did().filter((one) => one.startsWith("First")), [], "what the other field got")
      })
  ),
  walk(
    "adds-to",
    "Types into a field without emptying it, where it was recorded so",
    ["Walk.test.ts:478"],
    async (t) => {
      const { anew, did, site } = await lab(t, () => ({
        "/": `<h1>Lab</h1><p><input aria-label="Text" value="before" onblur="did(this.value)"></p>${button("Done")}`
      }))
      await t.open({}, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click({ label: "Text" })
          await page.press("End")
          await page.type("after")
          await page.click("Done")
          await t.until(() => did().length === 2, "all is done")
        })
        t.is(did()[0], "beforeafter", "what the recording wrote")
        anew()
        await browser.replay(await browser.newPage(), kept, { texts: { Text: "later" } })
        await t.until(() => did().length === 2, "all is done again", 3000)
        t.is(did()[0], "beforelater", "what the replay wrote")
      })
    }
  ),
  walk(
    "addresses",
    "Goes to each recorded address, and takes one that holds a secret from the program, or goes nowhere",
    ["Walk.test.ts:534"],
    async (t) => {
      const { site, url } = await portal(t)
      const token = "tok8f3a91c2d7e4b6a5"
      const signed = url(`/buy?coin=ETH&token=${token}`)
      await t.open({}, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(url("/buy?coin=BTC"))
          await page.goto(signed)
        })
        t.ok(!kept.includes(token), "the secret isn't in it")
        const before = site.seen.length
        await t.fails(browser.replay(await browser.newPage(), kept))
        t.is(site.seen.slice(before), [], "where it went without the secret")
        const end = await browser.replay(await browser.newPage(), kept, { address: signed })
        await t.until(async () => await truth(end) === "buy:ETH", "it ends there", 3000)
        t.is(
          site.seen.slice(before),
          ["GET /buy?coin=BTC", `GET /buy?coin=ETH&token=${token}`],
          "where it went"
        )
      })
    }
  ),
  walk(
    "texts-first",
    "Asks for every text that it will need before it does anything",
    ["Walk.test.ts:579"],
    async (t) => {
      const { site, url } = await portal(t)
      await t.open({}, async (browser) => {
        const kept = await recorded(t, browser, url, journeys.signin)
        const before = site.seen.length
        const failure = await t.fails(browser.replay(await browser.newPage(), kept, { texts: { Username: "bob" } }))
        t.is(failure.sent, false, "whether something was sent")
        t.is(site.seen.slice(before), [], "what it did")
      })
    }
  )
]

/** A page whose button leads to another site in a while, through a script of its own. */
const leading = (t: Test, there: string) =>
  lab(t, (state) => ({
    "/": `<h1>Start</h1>${
      button("Continue", `did('start'); setTimeout(() => location.href = '${state.other}/there', ${state.delay})`)
    }`,
    "/there": `<h1>There</h1>${button(there, "did('there')")}`
  })).then((one) => {
    one.state.other = one.site.other
    one.state.delay = 100
    return one
  })
const follows = async (t: Test, there: string) => {
  const { anew, did, site, state } = await leading(t, there)
  await t.open({}, async (browser) => {
    const kept = await browser.record(async (page) => {
      await page.goto(site.origin)
      await page.click("Continue")
      await page.waitFor({ role: "heading", name: "There" })
      await page.click(there)
      await t.until(() => did().length === 2, "all is done")
    })
    state.delay = 1500
    anew()
    await browser.replay(await browser.newPage(), kept)
    await t.until(() => did().length === 2, "all is done again", 3000)
    t.is(did(), ["start", "there"], "what the replay did")
  })
}

const steps = [
  walk(
    "every-kind",
    "Does each kind of act again: choosing, scrolling, hovering, dragging, a double-click, a right click, reloading and going back",
    ["Walk.steps.test.ts:327", "Walk.settle.test.ts:132"],
    async (t) => {
      const box = (name: string, on: string) =>
        `<button style="display:block;width:120px;height:40px;margin:10px" ${on}>${name}</button>`
      const { anew, did, site } = await lab(t, () => ({
        "/": `<h1>Kinds</h1><script>did("load")</script><p><label>Size <select onchange="did('chose-' + this.value)">
          <option>small</option><option>large</option></select></label></p>${
          box("Hover", `onmouseenter="did('hover')"`)
        }${box("Twice", `ondblclick="did('double')"`)}${box("Menu", `oncontextmenu="did('menu'); return false"`)}${
          box("From", `onmousedown="did('from')"`)
        }${box("To", `onmouseup="did('to')"`)}
          <div aria-label="Log" role="region" style="height:60px;overflow:auto" onscroll="did('scroll'); this.onscroll = null">
          <p style="height:400px">Lines</p></div>`,
        "/next": `<h1>Next</h1><script>did("next")</script>`
      }))
      const all = ["load", "chose-large", "hover", "double", "menu", "from", "to", "scroll", "load", "next", "load"]
      await t.open({ viewport: { width: 800, height: 700 } }, async (browser) => {
        const kept = await browser.record(async (page) => {
          const told = (n: number) => t.until(() => did().length === n, `${n} of them are told`, 5000)
          await page.goto(site.origin)
          await told(1)
          await page.select({ label: "Size" }, "large")
          await told(2)
          await page.hover("Hover")
          await page.click("Twice", { count: 2 })
          await page.click("Menu", { button: "right" })
          await told(5)
          await page.drag("From", "To")
          await told(7)
          await page.scroll({ y: 100, over: { role: "region", name: "Log" } })
          await told(8)
          await page.reload()
          await told(9)
          await page.goto(`${site.origin}/next`)
          await told(10)
          await page.back()
          await told(11)
        })
        t.is(did().toSorted(), all.toSorted(), "what the recording did")
        anew()
        await browser.replay(await browser.newPage(), kept)
        await t.until(() => did().length >= all.length, "all is done again", 3000).catch(() => {})
        t.is(did().toSorted(), all.toSorted(), "what the replay did")
      })
    }
  ),
  walk(
    "other-site",
    "Says so when the last act ends on another site than the recorded one",
    ["Walk.test.ts:507"],
    async (t) => {
      const { site, state } = await lab(t, (state) => ({
        "/": state.away === true
          ? (response) => response.writeHead(302, { location: `${site.other}/there` }).end()
          : "<h1>Here</h1>",
        "/there": "<h1>There</h1>"
      }))
      await t.open({}, async (browser) => {
        const kept = await browser.record((page) => page.goto(site.origin))
        state.away = true
        await t.fails(browser.replay(await browser.newPage(), kept), "refused", "not loaded")
      })
    }
  ),
  walk(
    "other-site-next",
    "Does nothing more once it has come to another site than the recorded one",
    ["Walk.test.ts:507"],
    async (t) => {
      const { anew, did, site, state } = await lab(t, (state) => ({
        "/": state.away === true
          ? (response) => response.writeHead(302, { location: `${site.other}/there` }).end()
          : `<h1>Here</h1>${button("Pay")}`,
        "/there": `<h1>There</h1>${button("Pay")}`
      }))
      await t.open({}, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click("Pay")
        })
        await t.until(() => did().length === 1, "it is done")
        state.away = true
        anew()
        const failure = await t.fails(browser.replay(await browser.newPage(), kept), "refused")
        t.is(failure.sent && t.library === "new", false, "whether something was sent")
        await t.sleep(300)
        t.is(did(), [], "what it did there")
      })
    }
  ),
  walk(
    "arrives-late",
    "Waits for the page on another site that an act leads to after a while",
    ["Walk.steps.test.ts:881", "Walk.steps.test.ts:838"],
    (t) => follows(t, "Confirm")
  ),
  walk(
    "arrives-late-alike",
    "Waits for the page on another site that an act leads to after a while, though the page before has a button of the same name",
    ["Walk.steps.test.ts:881", "Walk.steps.test.ts:918"],
    (t) => follows(t, "Continue")
  ),
  walk(
    "never-arrives",
    "Says so if the other site that an act leads to doesn't come",
    ["Walk.steps.test.ts:881", "Walk.steps.test.ts:838"],
    async (t) => {
      const { site, state } = await leading(t, "Confirm")
      await t.open({}, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click("Continue")
          await page.waitFor({ role: "heading", name: "There" })
          await page.press("Shift") // a walk knows where an act led once another act follows
        })
        state.delay = 60_000
        await t.fails(browser.replay(await browser.newPage(), kept), "refused", "not found", "not loaded")
      })
    }
  ),
  walk(
    "skips",
    "Leaves a box ticked that is ticked already, rather than turn it off",
    ["Walk.steps.test.ts:618"],
    async (t) => {
      const { anew, did, site, state } = await lab(t, (state) => ({
        "/": `<h1>Lab</h1><label><input type="checkbox" ${
          state.isTicked === true ? "checked" : ""
        } onchange="did('box')"> Breakfast</label>${button("Book")}`
      }))
      await t.open({}, async (browser) => {
        const plan = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click({ role: "checkbox", name: "Breakfast" })
          await page.click("Book")
          await t.until(() => did().length === 2, "all is done")
        })
        const kept = expecting(t, plan, 1, { _tag: "Checked", checked: true })
        anew()
        await browser.replay(await browser.newPage(), kept)
        await t.until(() => did().length === 2, "the box is ticked where it isn't", 3000)
        state.isTicked = true
        anew()
        const end = await browser.replay(await browser.newPage(), kept)
        await t.until(() => did().includes("Book"), "it goes on after the box", 3000)
        t.is(did(), ["Book"], "what it did")
        t.is(await end.evaluate(() => document.querySelector("input")!.checked), true, "whether it is ticked")
      })
    }
  ),
  walk(
    "once",
    "Going on after a stop never does an act again that may have been done, such as an order whose answer was lost",
    ["Walk.steps.test.ts:84", "Walk.steps.test.ts:164", "Walk.steps.test.ts:681"],
    async (t) => {
      const hang = "const end = Date.now() + 25000; while (Date.now() < end);"
      const { anew, did, site, state } = await lab(t, (state) => ({
        "/shop": `<h1>Shop</h1><p><button onmousedown="did('order'); ${
          state.hangs === true ? hang : ""
        }">Order</button></p>`
      }))
      const chrome = await running(t)
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(`${site.origin}/shop`)
          await page.click("Order")
          await t.until(() => did().length === 1, "it is done")
        })
        state.hangs = true
        anew()
        const tab = await browser.newPage(`${site.other}/shop`)
        const crash = await crasher(t, chrome.endpoint, `${site.other}/shop`)
        const stopping = browser.replay(tab, kept)
        stopping.catch(() => {})
        await t.until(() => did().length === 1, "the order is in")
        crash()
        const failure = await t.fails(stopping)
        state.hangs = false
        const next = await browser.newPage(`${site.origin}/shop`)
        await browser.replay(next, failure.left!).catch(() => {})
        await t.sleep(500)
        t.is(did(), ["order"], "the orders")
      })
    }
  ),
  walk(
    "may-be-done",
    "Says of an act that it may have been done, where the tab was lost in the middle of it",
    ["Walk.steps.test.ts:84", "Walk.steps.test.ts:164"],
    async (t) => {
      const { anew, did, site, state } = await lab(t, (state) => ({
        "/shop": `<h1>Shop</h1><p><button onmousedown="did('order'); ${
          state.hangs === true ? "const end = Date.now() + 25000; while (Date.now() < end);" : ""
        }">Order</button></p>`
      }))
      const chrome = await running(t)
      await t.open({ endpoint: chrome.endpoint }, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(`${site.origin}/shop`)
          await page.click("Order")
          await t.until(() => did().length === 1, "it is done")
        })
        state.hangs = true
        anew()
        const tab = await browser.newPage(`${site.other}/shop`)
        const crash = await crasher(t, chrome.endpoint, `${site.other}/shop`)
        const stopping = browser.replay(tab, kept)
        stopping.catch(() => {})
        await t.until(() => did().length === 1, "the order is in")
        crash()
        t.is((await t.fails(stopping)).sent, true, "whether something was sent")
      })
    }
  ),
  walk(
    "repeatable",
    "Goes again to an address that couldn't be reached, when the program goes on after the stop",
    ["Walk.steps.test.ts:327"],
    async (t) => {
      const { did, site, state } = await lab(t, (state) => ({
        "/": state.isDown === true ? (response) => response.destroy() : `<h1>Lab</h1>${button("Go")}`
      }))
      await t.open({}, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click("Go")
          await t.until(() => did().length === 1, "it is done")
        })
        state.isDown = true
        const tab = await browser.newPage()
        const failure = await t.fails(browser.replay(tab, kept), "not loaded")
        await t.sleep(500) // Chrome is still showing its own page about it
        state.isDown = false
        await browser.replay(tab, failure.left!)
        await t.until(() => did().length === 2, "it is done after all", 3000)
      })
    }
  ),
  walk(
    "where-it-stopped",
    "Says where it stopped, as something that can be kept in a file, and goes on from there without doing the rest again",
    ["Walk.steps.test.ts:105", "Walk.steps.test.ts:753"],
    async (t) => {
      const { anew, did, site, state } = await lab(t, (state) => ({
        "/": `<h1>Lab</h1>${button("One")}<div id="two" ${state.isLate === true ? "hidden" : ""}>${
          button("Two")
        }</div>${button("Three")}`
      }))
      await t.open({ patience: 1000 }, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          for (const name of ["One", "Two", "Three"]) await page.click(name)
          await t.until(() => did().length === 3, "all is done")
        })
        state.isLate = true
        anew()
        const tab = await browser.newPage()
        const failure = await t.fails(browser.replay(tab, kept), "not found", "not usable")
        t.is(failure.sent, false, "whether something was sent")
        t.is(did(), ["One"], "what was done before the stop")
        await tab.evaluate(() => {
          document.querySelector<HTMLElement>("#two")!.hidden = false
        })
        await browser.replay(tab, failure.left!)
        await t.until(() => did().length === 3, "the rest is done", 3000)
        t.is(did(), ["One", "Two", "Three"], "what was done in all")
      })
    }
  ),
  walk(
    "same-texts",
    "Goes on after a stop with the same texts as before, though some of the fields are filled in already",
    ["Walk.steps.test.ts:105"],
    async (t) => {
      const { did, site, state } = await lab(t, (state) => ({
        "/": `<h1>Lab</h1><p><label>City <input></label></p><div id="find" ${state.isLate === true ? "hidden" : ""}>${
          button("Find", "did(document.querySelector('input').value)")
        }</div>`
      }))
      await t.open({ patience: 1000 }, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.fill({ label: "City" }, "Rome")
          await page.click("Find")
          await t.until(() => did().length === 1, "it is done")
        })
        state.isLate = true
        const tab = await browser.newPage()
        const failure = await t.fails(browser.replay(tab, kept, { texts: { City: "Oslo" } }), "not found", "not usable")
        await tab.evaluate(() => {
          document.querySelector<HTMLElement>("#find")!.hidden = false
        })
        await browser.replay(tab, failure.left!, { texts: { City: "Oslo" } })
        await t.until(() => did().length === 2, "it is done after all", 3000)
        t.is(did(), ["Rome", "Oslo"], "what was looked for")
      })
    }
  ),
  walk(
    "bounded",
    "Gives up looking for what isn't there in the time it has",
    ["Walk.steps.test.ts:419", "Walk.steps.test.ts:947"],
    async (t) => {
      const { now, url } = await portal(t)
      await t.open({ patience: 1000 }, async (browser) => {
        const kept = await recorded(t, browser, url, journeys.team)
        now.turn = "removed"
        const tab = await browser.newPage()
        const began = Date.now()
        await t.fails(browser.replay(tab, kept, { old: { arrival: "1 second" } }), "not found", "refused")
        t.ok(Date.now() - began < 9000, `it gives up soon, not after ${Date.now() - began} ms`)
      })
    }
  ),
  walk(
    "saves-late",
    "Lets a page finish saving before the next act leaves it",
    ["Walk.settle.test.ts:132"],
    async (t) => {
      const { anew, did, site } = await lab(t, () => ({
        "/": `<h1>Form</h1><p id="state">Ready</p>${
          button(
            "Save",
            "state.textContent = 'Saving'; setTimeout(() => did('saved').then(() => state.textContent = 'Saved'), 250)"
          )
        }`,
        "/next": "<h1>Next</h1>"
      }))
      await t.open({}, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click("Save")
          await t.until(() => did().length === 1, "it is saved")
          await page.goto(`${site.origin}/next`)
        })
        anew()
        await browser.replay(await browser.newPage(), kept, {
          old: { settle: { quiet: "300 millis", timeout: "5 seconds" } }
        })
        await t.sleep(300)
        t.is(did(), ["saved"], "what was saved")
      })
    }
  ),
  walk(
    "live-page",
    "Ends, though the last act makes a page that never stops changing",
    ["Walk.settle.test.ts:63"],
    async (t) => {
      const { anew, did, site } = await lab(t, () => ({
        "/": `<h1>Lab</h1><p id="value">0</p>${
          button("Buy", "did('buy'); setInterval(() => value.textContent = Number(value.textContent) + 1, 20)")
        }`
      }))
      await t.open({}, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.click("Buy")
          await t.until(() => did().length === 1, "it is done")
        })
        anew()
        const began = Date.now()
        await browser.replay(await browser.newPage(), kept)
        t.ok(Date.now() - began < 12_000, `it ends soon, not after ${Date.now() - began} ms`)
        t.is(did(), ["buy"], "what it did")
      })
    }
  )
]

/** Records `act` on a page, changes the page by `turn`, and does it again. `first` and `after` are what each of them does. */
const again = (
  id: string,
  says: string,
  from: ReadonlyArray<string>,
  page: (state: any) => string,
  act: (page: Page, t: Test, did: () => ReadonlyArray<string>) => Promise<unknown>,
  { after, expect, first, stops = false, texts = {}, turn = {} }: {
    readonly first: ReadonlyArray<string>
    readonly after: ReadonlyArray<string>
    readonly stops?: boolean
    readonly turn?: object
    readonly texts?: Record<string, string>
    /** What the old library is told that step 1 is to bring about. */
    readonly expect?: object
  }
) =>
  walk(id, says, from, async (t) => {
    const { anew, did, site, state } = await lab(t, (state) => ({ "/": page(state) }))
    await t.open({ patience: 1500 }, async (browser) => {
      const plan = await browser.record(async (page) => {
        await page.goto(site.origin)
        await act(page, t, did)
        await t.until(() => did().length === first.length, "all is done")
      })
      t.is(did(), first, "what the recording did")
      const kept = expect === undefined ? plan : expecting(t, plan, 1, expect)
      Object.assign(state, turn)
      anew()
      const failure = await browser.replay(await browser.newPage(), kept, { texts }).then(
        () => undefined,
        (error: Failure) => error
      )
      await t.sleep(1500) // for what the page does late
      t.is(
        did(),
        after,
        `what the replay did, which ${failure === undefined ? "went on" : `stopped: ${failure.message}`}`
      )
      if (failure === undefined) t.ok(!stops, "it should have stopped")
      else {t.ok(
          stops && ["not found", "ambiguous", "refused"].includes(failure.reason),
          `it stopped: ${failure.message}`
        )}
    })
  })

const stricter = [
  again(
    "next-step-late",
    "Presses the button of the next step only once that step is there, though the step before has one of the same name",
    ["Walk.test.ts:111", "Walk.steps.test.ts:918"],
    (state) =>
      `<h1 id="at">Step 1</h1>${button("Continue", "go()")}<script>let step = 1
        const go = () => { did("leaves-" + step); setTimeout(() => { at.textContent = "Step " + ++step }, ${
        state.delay ?? 100
      }) }</script>`,
    async (page) => {
      await page.click("Continue")
      await page.waitFor({ role: "heading", name: "Step 2" })
      await page.click("Continue")
    },
    { first: ["leaves-1", "leaves-2"], after: ["leaves-1", "leaves-2"], turn: { delay: 1200 } }
  ),
  again(
    "another-item",
    "Stops where the same address shows another thing by now, such as the next invoice to approve",
    ["Walk.test.ts:111", "Walk.test.ts:652"],
    ({ no = 17 }) => `<h1>Invoice ${no}</h1>${button("Approve", `did('${no}')`)}`,
    (page) => page.click("Approve"),
    { first: ["17"], after: [], stops: true, turn: { no: 18 } }
  ),
  again(
    "gone-nested",
    "Stops where the thing itself has gone, and what is left has the same button in the same form",
    ["Walk.test.ts:111", "Walk.test.ts:144"],
    ({ all = ["shirt", "mug"] }) =>
      all.map((name: string) =>
        `<article><h2>${name}</h2><form onsubmit="return false"><fieldset><legend>Size</legend>
          <button type="button" onclick="did('${name}')">Add</button></fieldset></form></article>`
      ).join(""),
    async (page) => page.click(await nth(page, "button", "Add", 0)),
    { first: ["shirt"], after: [], stops: true, turn: { all: ["mug"] } }
  ),
  again(
    "unchanged-by-heading",
    "Does the same again on a page that hasn't changed, where only the heading over each button says which it is",
    ["Walk.test.ts:111", "Walk.test.ts:652"],
    () =>
      ["cap", "shirt", "mug"].map((name) => `<div><h2>${name}</h2>${button("Add to cart", `did('${name}')`)}</div>`)
        .join(""),
    async (page) => page.click(await nth(page, "button", "Add to cart", 1)),
    { first: ["shirt"], after: ["shirt"] }
  ),
  again(
    "column",
    "Does the same again on a page that hasn't changed, where the column says which one of a row it is",
    ["Walk.test.ts:111"],
    () =>
      `<table><thead><tr><th>Room</th><th>Monday</th><th>Tuesday</th></tr></thead><tbody>${
        ["Aula", "Attic"].map((room) =>
          `<tr><td>${room}</td>${
            ["Monday", "Tuesday"].map((day) => `<td><button onclick="did('${room}-${day}')">Book</button></td>`).join(
              ""
            )
          }</tr>`
        ).join("")
      }</tbody></table>`,
    async (page) => page.click(await nth(page, "button", "Book", 1)),
    { first: ["Aula-Tuesday"], after: ["Aula-Tuesday"] }
  ),
  again(
    "hidden-twin",
    "Isn't confused by a copy of the button that the page hides from people who listen to it",
    ["Walk.test.ts:126"],
    () => `<div aria-hidden="true">${button("Approve", "did('copy')")}</div>${button("Approve", "did('meant')")}`,
    (page) => page.click({ role: "button", name: "Approve" }),
    { first: ["meant"], after: ["meant"] }
  ),
  again(
    "editor",
    "Sends another message than the recorded one from an editor",
    ["Walk.test.ts:579", "Walk.test.ts:652"],
    () =>
      `<form onsubmit="return false"><div id="editor" contenteditable="true" role="textbox" aria-label="Message" style="min-height:20px"></div>
        <button type="button" onclick="did(editor.textContent)">Send</button></form>`,
    async (page) => {
      await page.fill({ role: "textbox", name: "Message" }, "Hello")
      await page.click("Send")
    },
    { first: ["Hello"], after: ["Hi"], texts: { Message: "Hi" } }
  ),
  again(
    "words-after",
    "Finds a link in the navigation though a count further on in it has changed",
    ["Walk.test.ts:652"],
    ({ count = 0 }) =>
      `<nav><a href="#offers" onclick="did('offers')">Offers</a> <a href="#cart">Cart (${count})</a></nav>`,
    (page) => page.click({ role: "link", name: "Offers" }),
    { first: ["offers"], after: ["offers"], turn: { count: 3 } }
  ),
  again(
    "skips-and-keys",
    "Presses a key on a box that it left alone, as it was ticked already",
    ["Walk.steps.test.ts:618", "Walk.test.ts:453"],
    ({ ticked = "" }) =>
      `<label><input type="checkbox" ${ticked} onchange="did('box')" onkeydown="if (event.key === 'Enter') did('key')"> Breakfast</label>`,
    async (page, t, did) => {
      await page.click({ role: "checkbox", name: "Breakfast" })
      await t.until(() => did().length === 1, "it is ticked")
      await page.press("Enter")
    },
    { first: ["box", "key"], after: ["key"], turn: { ticked: "checked" }, expect: { _tag: "Checked", checked: true } }
  ),
  walk(
    "left-without-texts",
    "Never writes the recorded text when it goes on after a stop without the texts it was given",
    ["Walk.steps.test.ts:134"],
    async (t) => {
      const { did, site, state } = await lab(t, (state) => ({
        "/": `<div id="form" ${state.isLate === true ? "hidden" : ""}><p><label>City <input></label></p>${
          button("Find", "did(document.querySelector('input').value)")
        }</div>`
      }))
      await t.open({ patience: 1000 }, async (browser) => {
        const kept = await browser.record(async (page) => {
          await page.goto(site.origin)
          await page.fill({ label: "City" }, "Rome")
          await page.click("Find")
          await t.until(() => did().length === 1, "it is done")
        })
        state.isLate = true
        const tab = await browser.newPage()
        const failure = await t.fails(browser.replay(tab, kept, { texts: { City: "Oslo" } }), "not found", "not usable")
        await tab.evaluate(() => {
          document.querySelector<HTMLElement>("#form")!.hidden = false
        })
        await browser.replay(tab, failure.left!).catch(() => {}) // to refuse is as good as to write the new one
        await t.sleep(300)
        t.ok(!did().slice(1).includes("Rome"), "it doesn't look for the recorded city")
      })
    }
  ),
  // Expected to pass on both.
  walk(
    "texts-then",
    "Goes on once it has the text that was missing",
    ["Walk.steps.test.ts:134"],
    async (t) => {
      const { url } = await portal(t)
      await t.open({}, async (browser) => {
        const kept = await recorded(t, browser, url, journeys.signin)
        const tab = await browser.newPage()
        const failure = await t.fails(browser.replay(tab, kept, { texts: { Username: "bob" } }))
        const end = await browser.replay(tab, failure.left!, { texts: { Username: "bob", Password: "other" } })
        await t.until(async () => await truth(end) === "signin:bob:5:0", "both fields have the new texts", 3000)
      })
    }
  )
]

const none = (id: string, says: string, from: ReadonlyArray<string>, why: string) =>
  left(`walk.${id}`, says, features, from, why)
const expectations =
  "The new Walk has no word for what an act is to bring about: a program looks for itself between two walks"
const receipts = "Receipts, restoring and versions of a walk are left out on purpose"

export default [
  ...recording,
  ...changed,
  ...input,
  ...steps,
  ...stricter,
  none("saved-version", "Refuses a saved plan that another version wrote", ["Walk.test.ts:304"], receipts),
  none(
    "canceled",
    "Keeps what it knows of a step that was canceled in the middle, and doesn't repeat it blindly",
    ["Walk.steps.test.ts:792"],
    receipts
  ),
  none(
    "checked",
    "Says a step is done only when the page shows what the step was to bring about",
    ["Walk.navigation.test.ts:172", "Walk.steps.test.ts:565", "Walk.steps.test.ts:569"],
    expectations
  ),
  none(
    "notice",
    "Doesn't take a notice that comes and goes for proof that a lost step was done",
    ["Walk.steps.test.ts:715"],
    expectations
  ),
  none(
    "impossible",
    "Refuses what a step can never bring about, such as a ticked link, before it does anything",
    ["Walk.steps.test.ts:376"],
    expectations
  ),
  none(
    "restless",
    "Doesn't begin the next act on a page that never comes to rest",
    ["Walk.settle.test.ts:99"],
    "The new one goes on after a while, as its documentation says: a page is settled after 5 seconds at most"
  ),
  none(
    "not-its-own",
    "Doesn't take a page that an earlier step led to for the result of this one",
    ["Walk.navigation.test.ts:84"],
    expectations
  )
]
