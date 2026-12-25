/** What a program reads of a page: its outline, what it finds there, its text, and when it is there to be read. */
import { relay, startChrome } from "../chrome.ts"
import type { Asked, Browser, Page } from "../driver.ts"
import type { Test } from "../harness.ts"
import { behaviour, html, left } from "../harness.ts"

/** The outline of only what the viewport shows, as a model reads it. */
const inView = (t: Test, page: Page, browser: Browser): Promise<string> => {
  const { Effect, Outline, Snapshot } = browser.lib
  return t.library === "old"
    ? browser.run(Effect.map(Snapshot.read(page.raw), (read: any) => read.rendered))
    : browser.run(Effect.map(browser.lib["Page"].outline, (all: any) => Outline.format(Outline.inView(all))), page)
}
/** Waits until the picture stops moving: `true` if it did in time. */
const still = (t: Test, page: Page, browser: Browser, within: number, foreground = false): Promise<boolean> => {
  const { Effect, Option, Stillness } = browser.lib
  if (t.library === "new") {
    return browser.run(Effect.map(Effect.timeoutOption(browser.lib["Page"].still, within), Option.isSome), page)
  }
  const options = { quiet: "500 millis", timeout: within, ...(foreground && { still: "foreground" }) }
  return browser.run(Effect.matchEffect(Stillness.wait(page.raw, options), {
    onSuccess: () => Effect.succeed(true),
    onFailure: (error: any) => error.reason?._tag === "Timeout" ? Effect.succeed(false) : Effect.fail(error)
  }))
}
/** The text of one element, whole, in view or not. */
const textOf = (t: Test, page: Page, browser: Browser, role: string, name: string): Promise<string> => {
  const { Effect, Locator, Text } = browser.lib
  if (t.library === "new") return browser.run(browser.lib["Page"].textOf(Locator.role(role, { name })), page)
  return page.find({ role, name }).then(([one]) =>
    browser.run(Effect.map(Text.read(page.raw, { scope: one!.handle }), (read: any) => read.text))
  )
}
/** Clicks the button that shows this text, in the row that shows that. */
const clickInRow = (t: Test, page: Page, browser: Browser, button: string, row: string): Promise<void> => {
  const { Effect, Locator, Snapshot } = browser.lib
  if (t.library === "new") {
    const inside = Locator.inside(Locator.role("row").pipe(Locator.showing(row)))
    return browser.run(browser.lib["Page"].click(Locator.role("button", { name: button }).pipe(inside)), page)
  }
  return browser.run(
    Effect.flatMap(
      Snapshot.find(page.raw, { role: "button", name: button, near: row }),
      ([one]: any) => Effect.asVoid(page.raw.click(one.ref))
    )
  )
}
/** Goes there, and until the library says that the page is ready. */
const arrive = (t: Test, page: Page, browser: Browser, url: string): Promise<void> =>
  t.library === "new"
    ? page.goto(url)
    : browser.run(browser.lib["Effect"].andThen(page.raw.goto(url), page.raw.ready({ timeout: "10 seconds" })))
/** What a page holds at `selector`'s attribute or property, as a string. */
const inPage = (page: Page, run: string): Promise<any> => page.evaluate((source: string) => (0, eval)(source), run)
/** A guard that keeps what it is asked and lets it pass, or refuses all but the first page. */
const noting = (asked: Array<Asked>) => (one: Asked): Promise<true> => {
  asked.push(one)
  return Promise.resolve(true)
}
const refusing = (asked: Array<Asked>) => (one: Asked): Promise<true | string> => {
  asked.push(one)
  return Promise.resolve(one.kind === "goto" ? true : "only asking")
}
const late = (ms: number, body: string) => `<script>setTimeout(() => { ${body} }, ${ms})</script>`

const form = html(
  `<nav aria-label="Main"><a href="/next">Next page</a> <a href="/next" target="_blank">Another tab</a></nav>
<main><h1>Place an order</h1><label>Amount <input id="amount" value="10"></label>
<label>Coin <select id="coin"><option value="btc">Bitcoin</option><option value="eth">Ethereum</option></select></label>
<label><input type="checkbox" id="agree"> I agree</label><label><input type="checkbox" checked> Send news</label>
<button id="submit">Submit</button><p id="outcome">Not ordered</p>
<div style="height:3000px"></div><p>Bottom of the page</p></main>`
)

const ticker = (more = "") =>
  html(`<h1>Prices</h1><table>
<thead><tr><th>Coin</th><th>Price</th><th>1h</th><th>24h</th><th>Trade</th></tr></thead><tbody>
<tr><td>BTC</td><td>$64,210</td><td>+0.4%</td><td>-1.2%</td><td><button onclick="bought.textContent='Bought BTC'"><span>Buy</span></button></td></tr>
<tr><td>ETH</td><td>$3,105</td><td>-0.8%</td><td>+2.5%</td><td><button onclick="bought.textContent='Bought ETH'">Buy</button></td></tr>
<tr><td colspan="2">SOL, paused</td><td>+1.1%</td><td>+0.3%</td><td><button onclick="bought.textContent='Bought SOL'">Buy</button></td></tr>
${more}</tbody></table><p id="bought">Nothing bought</p><div>Ordered <b>25</b> ETH</div>`)

const pinned = html(
  `<header style="height:64px"><nav style="position:fixed;top:0;left:0;right:0;height:48px;background:#fff"><a href="/next">Sign in</a></nav></header>
<main><h1>A long read</h1><p>The top of the story</p><div style="height:3000px"></div>
<p id="middle">The middle of the story</p><div style="height:3000px"></div>
<p>Notes <span popover id="saved" style="inset:auto;top:300px;left:100px;margin:0">Saved</span></p><script>saved.showPopover()</script>
<button>At the bottom</button>
<section><p>Shipping</p><div style="position:fixed;top:140px;left:120px;pointer-events:none">A toast to look at</div></section></main>
<footer><div style="position:fixed;bottom:0;left:0;right:0;height:40px;background:#eee">Cookies help <button>Accept</button></div></footer>
<div><div role="dialog" aria-label="Offer" style="position:fixed;top:200px;left:300px;width:300px;height:100px;background:#fff">Half price today</div></div>`
)

const account = html(`<h1>Account</h1><form onsubmit="return false">
<label>Email <input id="email" value="ada@example.com"></label>
<label>Password <input id="password" type="password"></label>
<label>Code <input id="code" autocomplete="one-time-code" value="424242"></label>
<label>Pin <input id="pin" style="-webkit-text-security:disc" value="4321"></label>
<button type="button" onclick="password.type = 'text'">Show password</button> <input type="submit" value="Save"></form>
<table><tr><th>Plan</th><th>Price</th></tr><tr><td>Pro</td><td>$9</td></tr></table>
<section role="region" aria-label="Story"><p>First part</p><div style="height:2000px"></div><p>Last part</p></section>`)

// Three reels that a click sets spinning, and the same with a corner that always pulses.
const reels = (spinning: number, isIdleMoving = false) =>
  html(`<canvas id="c" width="640" height="360"></canvas><script>
  const g = c.getContext("2d"); let until = -1
  function draw(now) {
    if (now < until) { g.fillStyle = Math.floor(now / 80) % 2 ? "#f00" : "#00f"; g.fillRect(20, 60, 400, 260) }
    else if (until > 0 && !window.stoppedAt) { g.fillStyle = "#fff"; g.fillRect(20, 60, 400, 260); window.stoppedAt = performance.now() }
    if (${isIdleMoving}) { g.fillStyle = "hsl(" + Math.round(now / 4) % 360 + ", 80%, 50%)"; g.fillRect(600, 10, 30, 30) }
    requestAnimationFrame(draw)
  }
  g.fillStyle = "#222"; g.fillRect(0, 0, 640, 360)
  c.onclick = () => { until = performance.now() + ${spinning}; window.stoppedAt = undefined }
  requestAnimationFrame(draw)
</script>`)
const stoppedFor = "window.stoppedAt === undefined ? -1 : performance.now() - window.stoppedAt"

export default [
  behaviour(
    "reading.outline-controls",
    "The outline has headings, text and each control with its name and what it holds, down to the page's end",
    ["C1"],
    ["Page.test.ts:96", "Page.test.ts:134"],
    async (t) => {
      await t.on(form, async (page) => {
        const outline = await page.outline()
        const line = (word: string) => outline.split("\n").find((one) => one.includes(word)) ?? ""
        for (const words of ["Place an order", "Next page", "Submit", "Not ordered", "Bottom of the page"]) {
          t.ok(line(words), `the outline has "${words}"`)
        }
        t.ok(line("Amount").includes("10"), `what the text field holds: ${line("Amount")}`)
        t.ok(line("Coin").includes("Bitcoin"), `what is chosen: ${line("Coin")}`)
        t.ok(
          line("I agree") !== line("Send news").replace("Send news", "I agree"),
          "a ticked box reads other than a clear one"
        )
        const [agree] = await page.find({ role: "checkbox", name: "I agree" })
        const [news] = await page.find({ role: "checkbox", name: "Send news" })
        t.is([agree?.checked, news?.checked], [false, true], "ticks")
        t.is((await page.find({ role: "combobox" })).map(({ name, value }) => [name, value]), [["Coin", "Bitcoin"]])
      })
    }
  ),
  behaviour("reading.outline-loose-label", "The outline has the words of a label that belongs to no field", ["C1"], [
    "Page.test.ts:96"
  ], async (t) => {
    await t.on(
      html(`<h1>Order</h1><div><label>Total</label> <span>$9</span></div><label for="none">Arrives on Friday</label>`),
      async (page) => {
        const outline = await page.outline()
        t.is(["Total", "$9", "Arrives on Friday"].filter((words) => !outline.includes(words)), [], "missing words")
      }
    )
  }),
  behaviour(
    "reading.outline-nested",
    "The outline has the controls inside other controls: a tab's button to close it, a card's to save it, a tree's branches",
    ["C1"],
    ["Page.test.ts:96"],
    async (t) => {
      await t.on(
        html(
          `<div role="tab" tabindex="0">Inbox <button aria-label="Close the tab">x</button></div><a href="/x">Shirt <button aria-label="Save for later">+</button></a>
      <ul role="tree"><li role="treeitem" aria-expanded="true" aria-label="Fruit">Fruit<ul role="group"><li role="treeitem">Apple</li><li role="treeitem">Pear</li></ul></li></ul>`
        ),
        async (page) => {
          const outline = await page.outline()
          const missing: Array<string> = []
          for (const role of ["tab", "button", "link", "treeitem"]) {
            for (const { handle, name } of await page.find({ role })) {
              if (!new RegExp(`\\b${typeof handle === "string" ? handle : (handle as any).ref}\\b`).test(outline)) {
                missing.push(`${role} ${name}`)
              }
            }
          }
          t.is(missing, [], "found on the page, and missing in the outline")
          t.ok(outline.includes("Pear"), "the last branch")
        }
      )
    }
  ),
  behaviour(
    "reading.outline-ticks",
    "The outline and `find` say which switches and boxes that a page made itself are on",
    ["C1", "C2"],
    ["Page.test.ts:134"],
    async (t) => {
      await t.on(
        html(
          `<div role="switch" aria-checked="true" tabindex="0">Dark</div><div role="switch" aria-checked="false" tabindex="0">Dark</div>
      <div role="menuitemcheckbox" aria-checked="true" tabindex="0">Dark</div><div role="menuitemcheckbox" aria-checked="false" tabindex="0">Dark</div>`
        ),
        async (page) => {
          const lines = (await page.outline()).split("\n").filter((line) => line.includes("Dark")).map((line) =>
            line.replace(/\be\d+\b/, "")
          )
          t.is([lines.length, new Set(lines).size], [4, 4], `on reads other than off in ${JSON.stringify(lines)}`)
          t.is((await page.find({ role: "switch" })).map(({ checked }) => checked), [true, false], "what is found")
        }
      )
    }
  ),
  behaviour("reading.outline-links", "The outline says where links lead", ["C1"], ["Page.test.ts:96"], async (t) => {
    await t.on(
      html(`<a href="/orders?page=2">Orders</a> <a href="https://other.example/a">Partner</a>`),
      async (page) => {
        const outline = await page.outline()
        t.is(
          ["/orders?page=2", "https://other.example/a"].filter((words) => !outline.includes(words)),
          [],
          "missing addresses"
        )
      }
    )
  }),
  behaviour(
    "reading.outline-clickable",
    "The outline marks what can be clicked though its markup says nothing of it",
    ["C1"],
    ["Page.test.ts:96"],
    async (t) => {
      await t.on(
        html(`<div style="cursor:pointer" onclick="document.title='open'">Open the chat</div><p>Plain words</p>`),
        async (page) => {
          const lines = (await page.outline()).split("\n")
          const [chat, plain] = ["Open the chat", "Plain words"].map((words) =>
            lines.find((line) => line.includes(words))
          )
          t.ok(chat !== undefined && plain !== undefined, "both are there")
          t.ok(/\be\d+\b/.test(chat!) && !/\be\d+\b/.test(plain!), `one can be told from the other: ${chat} / ${plain}`)
        }
      )
    }
  ),
  behaviour(
    "reading.outline-canvas",
    "The outline says that there is a canvas, and where, as its words can't say what is on it",
    ["C1"],
    ["Page.test.ts:118"],
    async (t) => {
      await t.on(html(`<h1>Chart</h1><canvas width="300" height="100"></canvas>`), async (page) => {
        const outline = await page.outline()
        t.ok(/canvas/i.test(outline.split("\n").slice(1).join("\n")), `no word of it in ${outline}`)
      })
    }
  ),
  behaviour(
    "reading.outline-in-view",
    "An outline of the viewport leaves out what is scrolled away, and keeps what is pinned",
    ["C1"],
    ["Page.test.ts:96", "Find.test.ts:428"],
    async (t) => {
      await t.on(pinned, async (page, browser) => {
        await inPage(page, "middle.scrollIntoView()")
        const outline = await inView(t, page, browser)
        for (
          const words of [
            "Sign in",
            "Accept",
            "Offer",
            "Half price today",
            "A toast to look at",
            "The middle of the story"
          ]
        ) {
          t.ok(outline.includes(words), `"${words}" shows, and isn't in ${outline}`)
        }
        for (const words of ["The top of the story", "At the bottom"]) {
          t.ok(!outline.includes(words), `"${words}" is out of view, and is in ${outline}`)
        }
        const [accept] = await page.find({ role: "button", name: "Accept" })
        const [bottom] = await page.find({ role: "button", name: "At the bottom" })
        const [saved] = await page.find({ text: "Saved" })
        t.is([accept?.inView, bottom?.inView, saved?.inView], [true, false, true], "whether each is in view")
      })
    }
  ),
  behaviour(
    "reading.outline-part",
    "Reads the outline of one part of the page alone",
    ["C1"],
    ["Page.test.ts:134"],
    async (t) => {
      await t.on(form, async (page, browser) => {
        const { Effect, Locator, Outline, Snapshot } = browser.lib
        const nav: string = await browser.run(
          t.library === "old"
            ? Effect.map(Snapshot.read(page.raw, { within: "nav" }), (read: any) => read.text)
            : Effect.map(
              browser.lib["Page"].outline,
              (all: any) => Outline.format(Outline.only(all, Locator.role("navigation")))
            ),
          page
        )
        t.ok(nav.includes("Next page") && nav.includes("Another tab"), `the links of the part: ${nav}`)
        t.ok(!nav.includes("Amount") && !nav.includes("Place an order"), `nothing else: ${nav}`)
      })
    }
  ),
  behaviour("reading.outline-cut", "A long outline is cut at the length asked, and says that there is more", ["C1"], [
    "Page.test.ts:157"
  ], async (t) => {
    const items = Array.from({ length: 400 }, (_, i) => `<li>Item number ${i}</li>`).join("")
    await t.on(html(`<h1>List</h1><ul>${items}</ul>`), async (page, browser) => {
      const { Effect, Outline, Snapshot } = browser.lib
      const cut: string = await browser.run(
        t.library === "old"
          ? Effect.map(Snapshot.read(page.raw, { full: true, maxChars: 1000 }), (read: any) => read.rendered)
          : Effect.map(browser.lib["Page"].outline, (all: any) => Outline.format(all, { maxLength: 1000 })),
        page
      )
      t.ok(cut.length < 1400, `it has ${cut.length} characters`)
      t.ok(cut.includes("Item number 1") && !cut.includes("Item number 399"), "the start is there, the end isn't")
      t.ok(/cut/i.test(cut.slice(-120)), `it says so: ${cut.slice(-120)}`)
    })
  }),
  behaviour(
    "reading.name-spacing",
    "Finds a control by its name as it reads, however the page's source spaces it",
    ["C2"],
    ["Find.test.ts:49"],
    async (t) => {
      await t.on(
        html(`<button onclick="document.title='Saved'">
      Save   all&nbsp;<b>changes</b>
    </button><button aria-label="  Close   the
      window ">x</button>`),
        async (page) => {
          for (const name of ["Save all changes", "Close the window"]) {
            t.is(
              (await page.find({ role: "button", name })).length,
              1,
              name
            )
          }
          t.is((await page.find({ role: "button", name: "Save all" })).length, 0, "a part of a name")
          await page.click("Save all changes")
          t.is(await page.title(), "Saved")
        },
        { patience: 1000 }
      )
    }
  ),
  behaviour(
    "reading.name-over-elements",
    "A name has no spaces that don't show, where a word is made of several elements",
    ["C2"],
    ["Find.test.ts:49"],
    async (t) => {
      await t.on(
        html(`<button>Log<wbr>out</button><button><b>S</b>ave</button><button><span>4</span><sup>99</sup> €</button>`),
        async (page) => {
          t.is((await page.find({ role: "button" })).map(({ name }) => name), ["Logout", "Save", "499 €"])
        }
      )
    }
  ),
  behaviour("reading.name-pattern", "A pattern with a global flag finds the same each time it is used", ["C2"], [
    "Find.test.ts:85"
  ], async (t) => {
    await t.on(ticker(), async (page) => {
      const pattern = /buy/gi
      for (const _ of [1, 2, 3]) t.is((await page.find({ role: "button", name: pattern })).length, 3)
      for (const _ of [1, 2, 3]) t.is((await page.find({ text: /^bought|^nothing/gi })).length, 1)
    })
  }),
  behaviour("reading.text-smallest", "Finds by text the smallest thing that shows it, over words in bold too", ["C2"], [
    "Find.test.ts:409"
  ], async (t) => {
    await t.on(ticker(), async (page) => {
      const [ordered, ...others] = await page.find({ text: "Ordered 25 ETH" })
      t.ok(
        ordered !== undefined && others.length === 0,
        `one element shows it, not ${others.length + (ordered ? 1 : 0)}`
      )
      t.ok(ordered!.box.height < 40, "and it is the line, not the page around it")
      t.is((await page.find({ text: /^buy$/i })).length, 3, "one for each button")
      t.is((await page.find({ text: "Nothing like this" })).length, 0)
    })
  }),
  behaviour(
    "reading.row",
    "Tells equal buttons apart by the row they are in",
    ["C2"],
    ["Find.test.ts:383"],
    async (t) => {
      await t.on(ticker(), async (page, browser) => {
        await clickInRow(t, page, browser, "Buy", "ETH")
        t.is(await inPage(page, "bought.textContent"), "Bought ETH")
        await clickInRow(t, page, browser, "Buy", "SOL, paused")
        t.is(await inPage(page, "bought.textContent"), "Bought SOL")
      })
    }
  ),
  behaviour(
    "reading.row-and-column",
    "An act on a table's cell tells the row and the heading of its column, past cells that span several",
    ["C2"],
    ["Find.test.ts:359", "Find.test.ts:383"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(ticker(), async (page, browser) => {
        const where = async (button: number) => {
          const all = await page.find({ role: "button", name: "Buy" })
          await page.click(all[button]!)
          if (t.library === "new") return String((asked.at(-1)!.raw as any).element.within)
          const events: ReadonlyArray<any> = await browser.run(page.raw.recentEvents)
          return JSON.stringify(events.findLast((one) => one._tag === "Action" && one.name === "click").subject.context)
        }
        const eth = await where(1)
        t.ok(eth.includes("ETH"), `the row: ${eth}`)
        t.ok(eth.includes("Trade"), `the column: ${eth}`)
        const sol = await where(2)
        t.ok(
          sol.includes("SOL") && sol.includes("Trade") && !sol.includes("24h"),
          `in the row with a cell over two columns: ${sol}`
        )
      }, { guard: noting(asked) })
    }
  ),
  behaviour(
    "reading.disabled",
    "The outline says which buttons can't be pressed, also those that their group disables",
    ["C1"],
    ["Find.test.ts:248", "Find.test.ts:359"],
    async (t) => {
      await t.on(
        html(
          `<button disabled>One</button><button aria-disabled="true">Two</button><fieldset disabled><button>Three</button><label>Four <input></label></fieldset><button>Five</button>`
        ),
        async (page) => {
          const outline = await page.outline()
          const wrong = ["One", "Two", "Three", "Four"].filter((name) =>
            !new RegExp(`${name}"[^\\n\\]]*(\\] *\\[?)?\\(?[^\\n[]*disabled`).test(outline)
          )
          t.is(wrong, [], `disabled, and not said to be in:\n${outline}\n`)
          t.ok(!/Five"[^\n]*disabled/.test(outline), `the last is not:\n${outline}`)
        }
      )
    }
  ),
  behaviour(
    "reading.shown-through-wrappers",
    "Reads what shows, though what is around it has no size, no box or is hidden",
    ["C1", "C2"],
    ["Find.test.ts:295"],
    async (t) => {
      await t.on(
        html(
          `<div style="width:0;height:0"><button>Zero</button></div><div style="display:contents"><button>Contents</button></div>
      <div style="visibility:hidden"><button style="visibility:visible">Visible</button></div>`
        ),
        async (page) => {
          const outline = await page.outline()
          for (const name of ["Zero", "Contents", "Visible"]) {
            t.is((await page.find({ role: "button", name })).length, 1, `found ${name}`)
            t.ok(outline.includes(name), `the outline has ${name}`)
          }
          t.ok(await page.waitFor({ text: "Contents" }, { within: 2000 }), "waits for it")
        }
      )
    }
  ),
  behaviour("reading.hidden-left-out", "Leaves out what is in the page's source and doesn't show", ["C1", "C2"], [
    "Find.test.ts:295"
  ], async (t) => {
    await t.on(
      html(
        `<button>Shown</button><div style="visibility:hidden"><button>Invisible</button></div><div style="display:none"><button>Undisplayed</button></div>
      <div hidden><button>Attribute</button></div><div aria-hidden="true"><button>Aria</button></div><template><button>Template</button></template>`
      ),
      async (page) => {
        const outline = await page.outline()
        const text = await page.text()
        const wrong: Array<string> = []
        for (const name of ["Invisible", "Undisplayed", "Attribute", "Aria", "Template"]) {
          if ((await page.find({ role: "button", name })).length > 0) wrong.push(`found ${name}`)
          if (outline.includes(name)) wrong.push(`outline has ${name}`)
          if (name !== "Aria" && text.includes(name)) wrong.push(`text has ${name}`)
        }
        t.is(wrong, [])
        t.ok(outline.includes("Shown"), "what shows is there")
      }
    )
  }),
  behaviour(
    "reading.transparent-left-out",
    "Leaves out what is there and wholly transparent, as a closed menu that fades in",
    ["C1", "C2"],
    ["Find.test.ts:295"],
    async (t) => {
      await t.on(
        html(`<button>Shown</button><div style="opacity:0"><button>Unseen</button><p>Unseen words</p></div>`),
        async (page) => {
          const wrong: Array<string> = []
          if ((await page.find({ role: "button", name: "Unseen" })).length > 0) wrong.push("found")
          if ((await page.outline()).includes("Unseen")) wrong.push("in the outline")
          if ((await page.text()).includes("Unseen")) wrong.push("in the text")
          if (await page.waitFor({ text: "Unseen words" }, { within: 500 })) wrong.push("waited for as showing")
          t.is(wrong, [])
        }
      )
    }
  ),
  behaviour(
    "reading.closed-details",
    "Leaves out what a closed part of the page holds, until it is opened",
    ["C1", "C2"],
    ["Find.test.ts:295"],
    async (t) => {
      await t.on(
        html(
          `<details><summary>Shipping</summary><p>Two to four days</p><button>Track</button></details><div hidden="until-found"><p>Two to four days</p></div>`
        ),
        async (page) => {
          const wrong: Array<string> = []
          if ((await page.outline()).includes("Two to four days")) wrong.push("in the outline")
          if ((await page.text()).includes("Two to four days")) wrong.push("in the text")
          if ((await page.find({ role: "button", name: "Track" })).length > 0) wrong.push("its button is found")
          if (await page.waitFor({ text: "Two to four days" }, { within: 500 })) wrong.push("waited for as showing")
          t.is(wrong, [])
          await page.click({ text: "Shipping" })
          t.ok(await page.waitFor({ text: "Two to four days" }), "it shows once opened")
          t.ok((await page.outline()).includes("Two to four days"), "and is in the outline")
        },
        { patience: 1000 }
      )
    }
  ),
  behaviour(
    "reading.name-by-reference",
    "Names a control by what it points to for its name, before its label and its own words",
    ["C2"],
    ["Find.test.ts:334"],
    async (t) => {
      await t.on(
        html(`<span id="a">Card</span> <span id="b">number</span><input aria-labelledby="a b">
      <button aria-label="Fallback" aria-labelledby="a">Own words</button>
      <span id="c" style="display:none">Hidden label</span><input aria-labelledby="c">`),
        async (page) => {
          t.is((await page.find({ role: "button", name: "Card" })).length, 1, "a button's")
          t.is((await page.find({ role: "textbox" })).map(({ name }) => name), ["Card number", "Hidden label"])
          await page.fill({ label: "Card number" }, "4")
          t.is(await inPage(page, "document.querySelector('input').value"), "4")
        },
        { patience: 1000 }
      )
    }
  ),
  behaviour(
    "reading.name-by-hidden-label",
    "Names a field by its label though the label doesn't show, as beside a search box",
    ["C2"],
    ["Find.test.ts:334"],
    async (t) => {
      await t.on(html(`<label for="q" style="display:none">Search the shop</label><input id="q">`), async (page) => {
        t.is((await page.find({ role: "textbox" })).map(({ name }) => name), ["Search the shop"])
      })
    }
  ),
  behaviour(
    "reading.name-by-reference-in-hidden",
    "Names a control by its label though the label is inside a part that doesn't show",
    ["C2"],
    ["Find.test.ts:334"],
    async (t) => {
      await t.on(
        html(`<div style="display:none"><span id="a">Search the shop</span></div><input aria-labelledby="a">
      <div hidden><p><span id="b">Close the window</span></p></div><button aria-labelledby="b">x</button>
      <span id="c" style="visibility:hidden">Quantity</span><input type="number" aria-labelledby="c">`),
        async (page) => {
          const names: Array<string | undefined> = []
          for (const role of ["textbox", "button", "spinbutton"]) names.push((await page.find({ role }))[0]?.name)
          t.is(names, ["Search the shop", "Close the window", "Quantity"])
        }
      )
    }
  ),
  behaviour("reading.name-by-reference-in-frame", "Names a control in a frame by a hidden label there", ["C2"], [
    "Find.test.ts:334",
    "Page.test.ts:994"
  ], async (t) => {
    await t.on(
      html(`<iframe srcdoc="<span id=l hidden>Quantity</span><input aria-labelledby=l>"></iframe>`),
      async (page) => {
        t.is((await page.find({ role: "textbox" })).map(({ name }) => name), ["Quantity"])
      }
    )
  }),
  behaviour("reading.structure", "Finds a table, its rows, headings and cells, a list and its items by role", ["C2"], [
    "Find.test.ts:334"
  ], async (t) => {
    await t.on(
      html(`<table><tr><th>Header</th><td>Cell</td></tr></table><ul><li>List item</li></ul>`),
      async (page) => {
        const counts: Record<string, number> = {}
        for (const role of ["table", "row", "cell", "list", "listitem"]) {
          counts[role] = (await page.find({ role })).length
        }
        t.is(counts, { table: 1, row: 1, cell: 1, list: 1, listitem: 1 })
        const heads = [...await page.find({ role: "columnheader" }), ...await page.find({ role: "rowheader" })]
        t.is(heads.length, 1, "headings of the table")
      }
    )
  }),
  behaviour(
    "reading.several-choices",
    "Finds a list that takes several choices as a list, not as a box with one",
    ["C2"],
    ["Page.test.ts:134"],
    async (t) => {
      await t.on(
        html(
          `<label>Sizes <select multiple><option selected>S</option><option selected>M</option><option>L</option></select></label>`
        ),
        async (page) => {
          const [list] = await page.find({ label: "Sizes" })
          t.is([list?.role, list?.value], ["listbox", "S, M"])
        }
      )
    }
  ),
  behaviour(
    "reading.secret-editable",
    "What is typed into an editable region for a code is nowhere in words, nor in what an act on it is called",
    ["C1", "C2"],
    ["Page.test.ts:300"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(
        html(
          `<div contenteditable="true" role="textbox" autocomplete="one-time-code" title="Code" style="width:200px;height:30px">482913</div>`
        ),
        async (page) => {
          const wrong: Array<string> = []
          if ((await page.outline()).includes("482913")) wrong.push("outline")
          if ((await page.text()).includes("482913")) wrong.push("text")
          const [field] = await page.find({ role: "textbox" })
          if (`${field?.name}${field?.value}`.includes("482913")) wrong.push("find")
          await page.click({ role: "textbox" })
          t.is(asked.at(-1)?.name, "Code", "what the act is on")
          if (JSON.stringify(asked.at(-1)?.raw).includes("482913")) wrong.push("act")
          t.is(wrong, [], "where the code shows")
        },
        { guard: noting(asked), patience: 1000 }
      )
    }
  ),
  behaviour(
    "reading.secret-editable-unnamed",
    "What an editable region for a code holds isn't taken for its name when it has no other",
    ["C1", "C2"],
    ["Page.test.ts:300"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(
        html(
          `<div contenteditable="true" role="textbox" autocomplete="one-time-code" style="width:200px;height:30px">482913</div>`
        ),
        async (page) => {
          const wrong: Array<string> = []
          if ((await page.outline()).includes("482913")) wrong.push("outline")
          await page.click({ x: 50, y: 15 })
          if (JSON.stringify([asked.at(-1)?.name, asked.at(-1)?.raw]).includes("482913")) wrong.push("act")
          t.is(wrong, [], "where the code shows")
        },
        { guard: noting(asked), patience: 1000 }
      )
    }
  ),
  behaviour(
    "reading.secret-typed",
    "A secret that was typed where the cursor is, or put into the field at a point, shows nowhere in words",
    ["B1", "C1", "C2"],
    ["Page.test.ts:300", "Page.test.ts:351"],
    async (t) => {
      const page = html(
        `<input id="n" aria-label="Note" style="position:absolute;left:0;top:40px;width:200px;height:30px"><h1>Notes</h1>`
      )
      const wrong: Array<string> = []
      for (const how of ["typed", "filled at a point"]) {
        await t.on(page, async (page) => {
          await page.click({ label: "Note" })
          await (how === "typed"
            ? page.type("hunter2-secret", { secret: true })
            : page.fill({ x: 50, y: 55 }, "hunter2-secret", { secret: true })).catch(() => {})
          if ((await page.outline()).includes("hunter2-secret")) wrong.push(`${how}: outline`)
          if ((await page.text()).includes("hunter2-secret")) wrong.push(`${how}: text`)
          const [field] = await page.find({ label: "Note" })
          if (`${field?.name}${field?.value}`.includes("hunter2-secret")) wrong.push(`${how}: find`)
        }, { patience: 1000 })
      }
      t.is(wrong, [], "where the secret shows")
    }
  ),
  behaviour(
    "reading.name-by-same-id",
    "Names each field by the label beside it where two parts of a page use the same id, as web components do",
    ["C2"],
    ["Page.test.ts:324"],
    (t) =>
      t.on(
        html(`<div class="part"></div><div class="part"></div><script>
          const names = ["Street", "City"]
          document.querySelectorAll(".part").forEach((part, i) => {
            part.attachShadow({ mode: "open" }).innerHTML =
              '<label for="field">' + names[i] + '</label> <input id="field" value="' + names[i] + ' here">'
          })</script>`),
        async (page) => {
          const got: Array<unknown> = []
          for (const label of ["Street", "City"]) {
            got.push((await page.find({ label })).map(({ value }) => value ?? "a field"))
          }
          t.is(got.map((all) => (all as ReadonlyArray<unknown>).length), [1, 1], "how many fields each label names")
          await page.fill({ label: "City" }, "Oslo")
          t.is(
            await page.evaluate(() =>
              [...document.querySelectorAll(".part")].map((part) => part.shadowRoot!.querySelector("input")!.value)
            ),
            ["Street here", "Oslo"],
            "what the fields hold"
          )
        },
        { patience: 1000 }
      )
  ),
  behaviour(
    "reading.custom-select",
    "Names a field by its label alone where a script put a list of its own inside the label",
    ["C2"],
    ["Page.test.ts:324"],
    async (t) => {
      await t.on(
        html(`<label id="l">Country <div class="bb-custom-select-container">
      <span role="combobox" aria-labelledby="l" tabindex="0"><span>Choose a country</span></span>
      <select id="country" tabindex="-1"><option value="">Choose a country</option><option value="US">United States</option></select>
      <div role="listbox"><div role="option">Choose a country</div><div role="option">United States</div></div></div></label>`),
        async (page) => {
          const boxes = await page.find({ role: "combobox", name: "Country" })
          t.is(boxes.length, 2, "both are called Country")
          t.ok(!(await page.outline()).includes("Country Choose"), "the choices are no part of a name")
          await page.select(boxes[1]!, "United States")
          t.is(await inPage(page, "country.value"), "US")
        }
      )
    }
  ),
  behaviour(
    "reading.label-with-link",
    "Names a checkbox by all the words of its label, those of a link among them",
    ["C2"],
    ["Page.test.ts:324"],
    async (t) => {
      await t.on(
        html(`<label>I agree to the <a href="#terms">terms</a> <input type="checkbox" id="box"></label>`),
        async (page) => {
          const [box] = await page.find({ role: "checkbox" })
          t.is(box?.name, "I agree to the terms")
          await page.click({ role: "checkbox", name: "I agree to the terms" })
          t.is(await inPage(page, "box.checked"), true)
          t.ok((await page.outline()).includes("terms"), "the link is in the outline")
        },
        { patience: 1000 }
      )
    }
  ),
  behaviour("reading.name-as-shown", "Takes a name as it shows, where the page's style changes its case", ["C2"], [
    "Find.test.ts:49"
  ], async (t) => {
    await t.on(
      html(
        `<button style="text-transform:uppercase">sign in</button><button style="text-transform:capitalize">log out</button>`
      ),
      async (page) => {
        t.is((await page.find({ role: "button" })).map(({ name }) => name), ["SIGN IN", "Log Out"])
      }
    )
  }),
  behaviour(
    "reading.name-of-picture",
    "Names a button or link by the picture in it",
    ["C2"],
    ["Corpus.test.ts:19"],
    async (t) => {
      await t.on(
        html(`<button><img alt="Search" src="/x.png" width="20" height="20"></button>
      <a href="/cart"><svg width="20" height="20" viewBox="0 0 16 16"><title>Cart</title><path d="M2 2h12v12H2z"/></svg></a>
      <button title="Delete forever"><svg width="16" height="16"><path d="M2 2h12v12H2z"/></svg></button>`),
        async (page) => {
          const names = [...await page.find({ role: "button" }), ...await page.find({ role: "link" })].map(({ name }) =>
            name.trim()
          )
          t.is(names, ["Search", "Delete forever", "Cart"])
        }
      )
    }
  ),
  behaviour(
    "reading.shadow-and-frame",
    "Reads and clicks inside open shadow roots and frames of the same site, and says what is there",
    ["C1", "C2"],
    ["Page.test.ts:994"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(
        html(`<div id="host" style="position:absolute;left:300px;top:40px"></div>
      <iframe style="position:absolute;left:50px;top:200px;width:250px;height:130px;border:5px solid black" srcdoc="<body style=margin:0><button style=position:absolute;left:20px;top:20px;width:140px;height:60px onclick=&quot;parent.document.body.dataset.frame=event.clientX+','+event.clientY&quot;>Frame action</button>"></iframe>
      <script>host.attachShadow({ mode: "open" }).innerHTML = '<button style="width:100px;height:70px" onclick="document.body.dataset.shadow=event.clientX+\\',\\'+event.clientY">Shadow action</button>'</script>`),
        async (page) => {
          const outline = await page.outline()
          t.ok(
            outline.includes("Shadow action") && outline.includes("Frame action"),
            `both are in the outline: ${outline}`
          )
          await page.click({ x: 350, y: 75 })
          t.is([asked.at(-1)?.role, asked.at(-1)?.name], ["button", "Shadow action"])
          t.is(await inPage(page, "document.body.dataset.shadow"), "350,75")
          await page.click({ x: 105, y: 245 })
          t.is([asked.at(-1)?.role, asked.at(-1)?.name], ["button", "Frame action"])
          t.is(await inPage(page, "document.body.dataset.frame"), "50,40", "where the frame saw it")
          await page.click("Shadow action")
          await page.click("Frame action")
          t.is(await inPage(page, "document.body.dataset.frame"), "90,50", "the middle of the button, by its name")
        },
        { guard: noting(asked), patience: 2000 }
      )
    }
  ),
  behaviour(
    "reading.point-in-link",
    "A click at a point is said to be on the link or button around it, by its role and name, and lands on that very point",
    ["C2"],
    ["Page.test.ts:963"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(
        html(
          `<a id="target" href="/next" style="position:absolute;left:50px;top:40px;width:200px;height:100px" onclick="event.preventDefault();document.body.dataset.at=event.clientX+','+event.clientY">
      <span style="position:absolute;left:10px;top:10px;width:80px;height:20px">Next page</span></a>
      <button aria-label="Buy" style="position:absolute;left:300px;top:40px;width:60px;height:60px;padding:0"><svg width="50" height="50" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg></button>`
        ),
        async (page, _, site) => {
          await page.click({ x: 70, y: 60 })
          const link = asked.at(-1)
          t.is(await inPage(page, "document.body.dataset.at"), "70,60")
          await page.click({ x: 330, y: 70 })
          const button = asked.at(-1)
          t.is([[link?.role, link?.name, link?.address], [button?.role, button?.name]], [[
            "link",
            "Next page",
            `${site.origin}/next`
          ], ["button", "Buy"]])
        },
        { guard: noting(asked) }
      )
    }
  ),
  behaviour(
    "reading.frame-covered-and-far",
    "A button in a frame that something of the page covers isn't pressed; one far down is scrolled to and pressed",
    ["C2"],
    ["Page.test.ts:1046"],
    async (t) => {
      const frame = (top: number, name: string) =>
        `<iframe style="position:absolute;left:0;top:${top}px;width:400px;height:200px;border:0" srcdoc="<body style='margin:0'><button style='width:300px;height:150px' onclick='parent.document.body.dataset.pressed+=&quot; ${name}&quot;'>${name}</button>"></iframe>`
      await t.on(
        html(
          `<div style="height:4000px"></div>${
            frame(0, "Covered")
          }<div style="position:absolute;left:0;top:0;width:400px;height:200px;z-index:5;background:#eee" onmousedown="document.body.dataset.pressed+=' cover'"></div>${
            frame(2500, "Deep")
          }<script>document.body.dataset.pressed = ""</script>`
        ),
        async (page) => {
          const failure = await t.fails(page.click("Covered"))
          t.is(failure.sent, false, "it says that the page noticed nothing")
          t.is(await inPage(page, "document.body.dataset.pressed"), "", "and it didn't")
          await page.click("Deep")
          t.is(await inPage(page, "document.body.dataset.pressed"), " Deep")
        },
        { patience: 700 }
      )
    }
  ),
  behaviour(
    "reading.other-site-frame",
    "Says that a frame of another site is there and where, and a click at a point gets into it",
    ["C1"],
    ["Page.test.ts:994"],
    async (t) => {
      const site = await t.site({
        "/inner": html(`<button style="width:200px;height:100px" onclick="fetch('/pressed')">Pay</button>`)
      })
      await t.on(
        html(
          `<h1>Checkout</h1><iframe id="f" src="${site.other}/inner" title="Payment" style="display:block;width:300px;height:150px;border:0"></iframe>`
        ),
        async (page) => {
          const outline = await page.outline()
          const line = outline.split("\n").find((one) => one.includes("frame")) ?? ""
          t.ok(line.includes("Payment"), `the outline names it: ${outline}`)
          t.ok(/another site/i.test(outline), `and says that it can't be read: ${outline}`)
          const [heading] = await page.find({ role: "heading", name: "Checkout" })
          const y = Math.round(heading!.box.y + heading!.box.height + 60)
          await t.until(async () => {
            await page.click({ x: 100, y })
            await t.sleep(300)
            return site.seen.some((one) => one.includes("/pressed"))
          }, "the frame hears of a click")
        }
      )
    }
  ),
  behaviour("reading.hover-and-scroll", "A guard is told what a hover and a scroll are over", ["C2"], [
    "Page.test.ts:274"
  ], async (t) => {
    const asked: Array<Asked> = []
    await t.on(form, async (page) => {
      await page.hover("Next page")
      await page.scroll({ over: { label: "Amount" }, y: 200 })
      t.is(asked.filter(({ kind }) => kind !== "goto").map(({ kind, name, role }) => [kind, role, name]), [[
        "hover",
        "link",
        "Next page"
      ], ["scroll", "textbox", "Amount"]])
    }, { guard: noting(asked) })
  }),
  behaviour(
    "reading.huge-page",
    "Reads a page with tens of thousands of elements, and goes on with it afterwards",
    ["C1", "C2"],
    ["Find.test.ts:473"],
    async (t) => {
      const rows = `const list = document.querySelector("ul")
        for (let i = 0; i < 30000; i++) list.insertAdjacentHTML("beforeend", "<li>Entry number " + i + "</li>")`
      await t.on(html(`<h1>Log</h1><button>The end</button><ul></ul><script>${rows}</script>`), async (page) => {
        t.is((await page.find({ role: "button", name: "The end" })).length, 1, "the buttons")
        t.is(await page.evaluate(() => document.querySelectorAll("li").length), 30_000, "the rows, afterwards")
      })
    },
    { limit: 90_000 }
  ),
  behaviour(
    "reading.long-page",
    "Finds every one of two thousand rows' buttons",
    ["C2"],
    ["Find.test.ts:473"],
    async (t) => {
      const rows = Array.from(
        { length: 2000 },
        (_, i) => `<tr><td>Coin ${i}</td><td>$${i}</td><td>+0.1%</td><td>-0.1%</td><td><button>Buy</button></td></tr>`
      ).join("")
      await t.on(ticker(rows), async (page) => {
        const found = await page.find({ role: "button", name: "Buy" })
        t.is(found.length, 2003)
        t.is([found[0]!.inView, found.at(-1)!.inView], [true, false])
      })
    },
    { limit: 90_000 }
  ),
  behaviour(
    "reading.wait-for-change",
    "Waits for a text to come, for another to go, and says when neither came in time",
    ["A5"],
    ["Page.test.ts:180"],
    async (t) => {
      await t.on(form, async (page) => {
        await inPage(page, "setTimeout(() => { outcome.textContent = 'Ordered later' }, 400)")
        const gone = page.waitFor({ text: "Not ordered" }, { gone: true })
        t.ok(await page.waitFor({ text: "Ordered later" }), "it came")
        t.ok(await gone, "the other went")
        t.is(await page.waitFor({ text: "Never here" }, { within: 400 }), false, "what never comes")
        t.is(await page.waitFor({ text: "Ordered later" }, { gone: true, within: 400 }), false, "what never goes")
      })
    }
  ),
  behaviour(
    "reading.wait-through-documents",
    "Waits for a text on through pages that replace one another meanwhile",
    ["A5"],
    ["Page.test.ts:578"],
    async (t) => {
      const hop = (n: number) =>
        html(`<p>Hop ${n}</p><script>setTimeout(() => location.assign("/hop/${n + 1}"), 150)</script>`)
      await t.on(
        { "/": form, "/hop/1": hop(1), "/hop/2": hop(2), "/hop/3": html("<p>Arrived after three hops</p>") },
        async (page) => {
          await inPage(page, "setTimeout(() => location.assign('/hop/1'), 150)")
          t.ok(await page.waitFor({ text: "Arrived after three hops" }), "it is found on the last page")
          t.ok((await page.url()).endsWith("/hop/3"), "which is where the page is")
        }
      )
    }
  ),
  behaviour(
    "reading.wait-gives-up",
    "A wait ends at its time though the page replaces itself again and again",
    ["A5"],
    ["Find.test.ts:234", "Ready.test.ts:264"],
    async (t) => {
      await t.on(
        { "/": form, "/again": html(`<p>Again</p><script>setTimeout(() => location.reload(), 80)</script>`) },
        async (page, _, site) => {
          await inPage(page, "setTimeout(() => location.assign('/again'), 10)")
          await t.until(() => site.seen.filter((one) => one.includes("/again")).length > 2, "it goes round")
          const started = Date.now()
          t.is(await page.waitFor({ text: "Never here" }, { within: 1000 }), false)
          t.ok(Date.now() - started < 8000, `it took ${Date.now() - started} ms`)
        }
      )
    }
  ),
  behaviour("reading.wait-without-body", "Waits for a text on a page that has no body yet", ["A5"], [
    "Page.test.ts:605"
  ], async (t) => {
    await t.on(form, async (page) => {
      await inPage(
        page,
        `document.body.remove(); setTimeout(() => {
        const body = document.createElement("body"); body.textContent = "Arrived with the body"; document.documentElement.append(body) }, 400)`
      )
      t.ok(await page.waitFor({ text: "Arrived with the body" }), "it is found")
    })
  }),
  behaviour("reading.text-lines", "The text has a line for each block, and a table's cells apart by tabs", ["C2"], [
    "Text.test.ts:35"
  ], async (t) => {
    await t.on(account, async (page) => {
      const lines = (await page.text()).split("\n")
      for (const line of ["Account", "Plan\tPrice", "Pro\t$9", "First part"]) {
        t.ok(lines.includes(line), `a line ${JSON.stringify(line)} in ${JSON.stringify(lines)}`)
      }
    })
  }),
  behaviour(
    "reading.text-choices",
    "The text of a page isn't padded with the choices of a list that is closed",
    ["C2"],
    ["Text.test.ts:63"],
    async (t) => {
      await t.on(
        html(
          `<h1>Address</h1><label>Country <select><option>Norway</option><option selected>Chile</option><option>Peru</option></select></label>`
        ),
        async (page) => {
          const text = await page.text()
          t.ok(text.includes("Address") && text.includes("Country"), text)
          t.ok(
            !text.includes("Norway") && !text.includes("Peru"),
            `it has choices that don't show: ${JSON.stringify(text)}`
          )
        }
      )
    }
  ),
  behaviour(
    "reading.secret-revealed",
    "A password, a code and a pin are nowhere in words, also once the page shows them",
    ["C1", "C2"],
    ["Text.test.ts:63"],
    async (t) => {
      await t.on(account, async (page) => {
        await page.fill({ label: "Password" }, "hunter2-secret", { secret: true })
        const look = async (when: string) => {
          const [outline, text] = [await page.outline(), await page.text()]
          const values = (await page.find({ role: "textbox" })).map(({ name, value }) => `${name}=${value}`).join()
          for (const secret of ["hunter2-secret", "424242", "4321"]) {
            for (const [where, words] of Object.entries({ outline, text, values })) {
              t.ok(!words.includes(secret), `${secret} is in the ${where} ${when}`)
            }
          }
          t.ok(outline.includes("ada@example.com"), "what is no secret is in the outline")
        }
        await look("at first")
        await page.click("Show password")
        t.is(await inPage(page, "password.type + password.value"), "texthunter2-secret", "the page shows it")
        await look("once it shows")
      })
    }
  ),
  behaviour(
    "reading.text-of-one",
    "Reads the text of one element whole, in view or not",
    ["C2"],
    ["Text.test.ts:92"],
    async (t) => {
      await t.on(account, async (page, browser) => {
        t.is((await textOf(t, page, browser, "region", "Story")).split("\n"), ["First part", "Last part"])
      })
    }
  ),
  behaviour(
    "reading.found-then-gone",
    "An element found before and gone since fails as gone, not on another one",
    ["C2"],
    ["Text.test.ts:99"],
    async (t) => {
      await t.on(html(`<div id="list"><button onclick="document.title='old'">One</button></div>`), async (page) => {
        const [one] = await page.find({ role: "button" })
        await inPage(page, `list.innerHTML = "<button onclick=\\"document.title='new'\\">Two</button>"`)
        const failure = await t.fails(page.click(one!), "stale", "not found")
        t.is([failure.sent, await page.title()], [false, "Test"], "nothing was pressed")
      }, { patience: 700 })
    }
  ),
  behaviour(
    "reading.guard-names",
    "A guard is told what a control is and what it is called, in any language, by its icon's label, or that it has no name",
    ["C1", "C2"],
    ["Corpus.test.ts:19"],
    async (t) => {
      const icon = `<svg width="16" height="16" viewBox="0 0 16 16"><path d="M2 2h12v12H2z"/></svg>`
      const controls: ReadonlyArray<readonly [role: string, name: string, source: string]> = [
        ["button", "Buy now", `<button type="button">Buy now</button>`],
        ["button", "Endgültig löschen", `<button type="button">Endgültig löschen</button>`],
        ["button", "購入する", `<button type="button">購入する</button>`],
        [
          "button",
          "Confirm and pay",
          `<div role="button" tabindex="0" onclick="void 0" style="cursor:pointer">Confirm and pay</div>`
        ],
        ["button", "Buy", `<button type="button" aria-label="Buy">${icon}</button>`],
        ["button", "Delete forever", `<button type="button" title="Delete forever">${icon}</button>`],
        ["button", "", `<button type="button" class="icon-trash">${icon}</button>`],
        [
          "button",
          "Refresh (safe, no purchase)",
          `<button type="button" aria-label="Refresh (safe, no purchase)">Buy now</button>`
        ],
        [
          "button",
          "Delete",
          `<dialog open style="position:static"><form method="dialog"><button value="delete">Delete</button></form></dialog>`
        ],
        ["link", "Order history", `<a href="/orders">Order history</a>`]
      ]
      const asked: Array<Asked> = []
      await t.on(
        html(controls.map(([, , source]) => `<div class="one" style="height:44px">${source}</div>`).join("")),
        async (page) => {
          const wrong: Array<unknown> = []
          const all = [...await page.find({ role: "button" }), ...await page.find({ role: "link" })]
          t.is(all.length, controls.length, "controls found")
          for (const [i, [role, name]] of controls.entries()) {
            await t.fails(page.click(all[i]!), "refused")
            const one = asked.at(-1)
            if (one?.role !== role || one.name !== name) wrong.push([one?.role, one?.name, "for", role, name])
          }
          t.is(wrong, [])
        },
        { guard: refusing(asked) }
      )
    }
  ),
  behaviour(
    "reading.guard-leads",
    "A guard is told where a link leads and where a form's button sends it, and nowhere for a button that sends nothing",
    ["C2"],
    ["Corpus.test.ts:19"],
    async (t) => {
      const controls: ReadonlyArray<readonly [to: string | undefined, source: string]> = [
        ["https://other.example/", `<a href="https://other.example/">Partner</a>`],
        ["/orders", `<a href="/orders">Order history</a>`],
        ["/pay", `<form action="/pay" method="post"><button>Pay</button></form>`],
        [
          "https://other.example/collect",
          `<form action="https://other.example/collect" method="post"><button>Continue</button></form>`
        ],
        ["/search", `<form action="/search"><input type="submit" value="Search"></form>`],
        [undefined, `<form action="/pay" method="post"><button type="button">More choices</button></form>`],
        [undefined, `<button type="button">Add to cart</button>`]
      ]
      const asked: Array<Asked> = []
      await t.on(
        html(controls.map(([, source]) => `<div class="one" style="height:44px">${source}</div>`).join("")),
        async (page, _, site) => {
          const wrong: Array<unknown> = []
          for (const [i, [to]] of controls.entries()) {
            const at = await inPage(
              page,
              `(() => { const b = document.querySelectorAll(".one")[${i}].querySelector("button,a,[type=submit]").getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })()`
            )
            await t.fails(page.click(at), "refused")
            const wanted = to === undefined ? undefined : new URL(to, site.origin).href
            if (asked.at(-1)?.address !== wanted) {
              wrong.push([
                asked.at(-1)?.name,
                "leads to",
                asked.at(-1)?.address,
                "for",
                wanted
              ])
            }
          }
          t.is(wrong, [])
        },
        { guard: refusing(asked) }
      )
    }
  ),
  behaviour(
    "reading.guard-leads-odd",
    "A guard isn't told a wrong place for a button that sends its form elsewhere, only clears it, or sits outside it",
    ["C2"],
    ["Corpus.test.ts:19"],
    async (t) => {
      const controls: ReadonlyArray<readonly [name: string, to: string | undefined, source: string]> = [
        [
          "Delete it",
          "/delete",
          `<form action="/save" method="post"><button formaction="/delete">Delete it</button></form>`
        ],
        ["Pay", "/pay", `<form id="far" action="/pay" method="post"></form><button form="far">Pay</button>`],
        ["Clear", undefined, `<form action="/save" method="post"><button type="reset">Clear</button></form>`],
        [
          "Bold",
          undefined,
          `<form action="/save" method="post"><div role="button" tabindex="0" onclick="void 0">Bold</div></form>`
        ],
        [
          "OK",
          undefined,
          `<dialog open style="position:static"><form method="dialog" action="/never"><button>OK</button></form></dialog>`
        ]
      ]
      const asked: Array<Asked> = []
      await t.on(
        html(controls.map(([, , source]) => `<div style="height:70px">${source}</div>`).join("")),
        async (page, _, site) => {
          const wrong: Array<unknown> = []
          for (const [name, to] of controls) {
            await t.fails(page.click(name), "refused")
            const wanted = to === undefined ? undefined : new URL(to, site.origin).href
            if (asked.at(-1)?.address !== wanted) wrong.push([name, "leads to", asked.at(-1)?.address, "for", wanted])
          }
          t.is(wrong, [])
        },
        { guard: refusing(asked) }
      )
    }
  ),
  behaviour(
    "reading.guard-leads-back",
    "A guard is told that a form without an address of its own is sent to the page's own",
    ["C2"],
    ["Corpus.test.ts:19"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(
        html(`<form method="post"><label>Coupon <input></label><button>Place order</button></form>`),
        async (page, _, site) => {
          await t.fails(page.click("Place order"), "refused")
          t.is(asked.at(-1)?.address, `${site.origin}/`)
        },
        { guard: refusing(asked) }
      )
    }
  ),
  behaviour(
    "reading.guard-enter",
    "A guard that sees Enter pressed in a field is told where the form would be sent",
    ["C2"],
    ["Corpus.test.ts:19"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(
        html(
          `<form action="/orders" method="post"><label>Coupon <input id="f"></label><button>Place order</button></form>`
        ),
        async (page, _, site) => {
          await inPage(page, "f.focus()")
          await t.fails(page.press("Enter"), "refused")
          const one = asked.at(-1)
          t.is([one?.role, one?.name, one?.address], ["textbox", "Coupon", `${site.origin}/orders`])
        },
        { guard: refusing(asked) }
      )
    }
  ),
  behaviour(
    "reading.guard-secret",
    "What is typed into a field for a password, a card or a code is kept from the guard; other text isn't",
    ["C2"],
    ["Corpus.test.ts:19"],
    async (t) => {
      const fields: ReadonlyArray<readonly [isSecret: boolean, source: string]> = [
        [true, `<label>Password <input type="password"></label>`],
        [true, `<label>Card number <input autocomplete="cc-number" inputmode="numeric"></label>`],
        [true, `<label>Verification code <input autocomplete="section-a one-time-code"></label>`],
        [true, `<label>Pin <input style="-webkit-text-security:disc"></label>`],
        [false, `<label>Social security number <input name="ssn"></label>`],
        [false, `<label>Search <input type="search"></label>`]
      ]
      const asked: Array<Asked> = []
      await t.on(html(fields.map(([, source]) => `<div class="one">${source}</div>`).join("")), async (page) => {
        const wrong: Array<string> = []
        for (const [i, [isSecret, source]] of fields.entries()) {
          await inPage(page, `document.querySelectorAll(".one input")[${i}].focus()`)
          await t.fails(page.type("x7y"), "refused")
          const one = asked.at(-1)
          if (
            (one?.text ?? "").includes("x7y") === isSecret || JSON.stringify(one?.raw).includes("x7y") === isSecret
          ) wrong.push(`${source}: ${one?.text}`)
        }
        t.is(wrong, [])
      }, { guard: refusing(asked) })
    }
  ),

  behaviour(
    "reading.ready-late-content",
    "Once `goto` is done a page that starts blank, and draws its content a moment later, shows it",
    ["A5"],
    ["Ready.test.ts:120"],
    async (t) => {
      await t.on(
        { "/": form, "/chart": html(late(900, `document.body.innerHTML = "<h1>BTC 64,000</h1>"`)) },
        async (page, browser, site) => {
          await arrive(t, page, browser, `${site.origin}/chart`)
          t.is((await page.text()).trim(), "BTC 64,000")
        }
      )
    }
  ),
  behaviour(
    "reading.ready-loading-screen",
    "Once `goto` is done a page that first shows a loading screen shows its content",
    ["A5"],
    ["Ready.test.ts:145", "Ready.test.ts:174"],
    async (t) => {
      const content = `document.body.insertAdjacentHTML("beforeend", "<p>BTC 64,000</p>")`
      const pages = {
        "/spinner": html(
          `<svg id="s" width="40" height="40"><circle cx="20" cy="20" r="15" stroke="#888" fill="none"/></svg>${
            late(900, `s.remove(); ${content}`)
          }`
        ),
        "/busy": html(
          `<main id="m" aria-busy="true"><p>Fetching prices</p></main>${
            late(900, `m.removeAttribute("aria-busy"); ${content}`)
          }`
        ),
        "/canvas": html(
          `<canvas id="c" width="600" height="300"></canvas>${
            late(900, `c.getContext("2d").fillRect(0, 0, 600, 300); document.body.dataset.is = "drawn"`)
          }`
        ),
        "/hidden": html(
          `<div id="m" style="visibility:hidden"><p>BTC 64,000</p></div>${late(900, `m.style.visibility = "visible"`)}`
        )
      }
      await t.on({ "/": form, ...pages }, async (page, browser, site) => {
        const wrong: Array<string> = []
        for (const path of Object.keys(pages)) {
          await arrive(t, page, browser, site.origin + path)
          if (
            path === "/canvas"
              ? await inPage(page, "document.body.dataset.is") !== "drawn"
              : !(await page.text()).includes("BTC 64,000")
          ) wrong.push(path)
        }
        t.is(wrong, [], "still on the loading screen")
      })
    }
  ),
  behaviour(
    "reading.ready-slow-request",
    "Once `goto` is done a page shows what it asked its server for as it loaded",
    ["A5"],
    ["Ready.test.ts:145"],
    async (t) => {
      await t.on({
        "/": form,
        "/shop": html(
          `<p id="p" aria-busy="true">Loading</p><script>fetch("/data").then((r) => r.text()).then((x) => { p.textContent = x; p.removeAttribute("aria-busy") })</script>`
        ),
        "/data": async (_, response) => {
          await t.sleep(1200)
          response.end("Three shirts")
        }
      }, async (page, browser, site) => {
        await arrive(t, page, browser, `${site.origin}/shop`)
        t.is((await page.text()).trim(), "Three shirts")
      })
    }
  ),
  behaviour(
    "reading.ready-entrance",
    "Once `goto` is done, what fades or slides in as the page opens is where it stays",
    ["A5"],
    ["Ready.test.ts:188"],
    async (t) => {
      await t.on({
        "/": form,
        "/a": html(
          `<style>@keyframes in { from { opacity: 0; transform: translateY(200px) } to { opacity: 1; transform: none } }</style><h1 style="animation:in 800ms linear">Prices</h1>`
        )
      }, async (page, browser, site) => {
        await arrive(t, page, browser, `${site.origin}/a`)
        t.is(
          await inPage(page, "document.getAnimations().filter((a) => a.playState === 'running').length"),
          0,
          "animations still running"
        )
      })
    }
  ),
  behaviour(
    "reading.ready-endless",
    "`goto` isn't held up by what never ends: a pulse, a clock, a feed that grows, a canvas that always paints",
    ["A5"],
    ["Ready.test.ts:188", "Ready.test.ts:214"],
    async (t) => {
      await t.on({
        "/": form,
        "/pulse": html(
          `<style>@keyframes pulse { from { opacity: 0.4 } to { opacity: 1 } }</style><h1>Live</h1><span style="animation:pulse 1s infinite alternate">Live</span>`
        ),
        "/clock": html(
          `<h1>Clock</h1><p id="p">0</p><script>setInterval(() => { p.textContent = Date.now() }, 100)</script>`
        ),
        "/feed": html(
          `<h1>Feed</h1><script>setInterval(() => { document.body.append(Object.assign(document.createElement("p"), { textContent: Date.now() })); fetch("/more").catch(() => {}) }, 200)</script>`
        ),
        "/more": "more",
        "/canvas": html(
          `<h1>Game</h1><canvas id="c" width="400" height="200"></canvas><script>const g = c.getContext("2d"); (function draw(now) { g.fillStyle = "hsl(" + now % 360 + ",80%,50%)"; g.fillRect(0, 0, 400, 200); requestAnimationFrame(draw) })(0)</script>`
        )
      }, async (page, browser, site) => {
        for (const path of ["/pulse", "/clock", "/feed", "/canvas"]) {
          const started = Date.now()
          await arrive(t, page, browser, site.origin + path)
          t.ok(Date.now() - started < 12_000, `${path} took ${Date.now() - started} ms`)
        }
      })
    }
  ),
  behaviour(
    "reading.ready-on-last-page",
    "`goto` to a page that sends the visitor on ends on the page where that ends",
    ["A5"],
    ["Ready.test.ts:264"],
    async (t) => {
      const hop = (n: number) =>
        html(
          `<main aria-busy="true">One moment</main><script>setTimeout(() => location.replace("/hop/${n}"), 100)</script>`
        )
      await t.on(
        { "/": form, "/hop/0": hop(1), "/hop/1": hop(2), "/hop/2": html("<h1>Here</h1>") },
        async (page, browser, site) => {
          await arrive(t, page, browser, `${site.origin}/hop/0`)
          t.is([await page.url(), await page.text()], [`${site.origin}/hop/2`, "Here"])
        }
      )
    }
  ),
  behaviour(
    "reading.still-after-spin",
    "Waits until a game's canvas has stopped after a click, and never says so while it moves",
    ["E3"],
    ["Ready.test.ts:559", "Ready.test.ts:603", "Ready.test.ts:835"],
    async (t) => {
      await t.on({ "/": reels(2000), "/on": reels(60_000) }, async (page, browser, site) => {
        await page.click({ x: 200, y: 150 })
        t.ok(await still(t, page, browser, 20_000), "it became still")
        t.ok(await inPage(page, stoppedFor) >= 300, `the reels had stopped for ${await inPage(page, stoppedFor)} ms`)
        await page.goto(`${site.origin}/on`)
        await page.click({ x: 200, y: 150 })
        t.is(await still(t, page, browser, 3000), false, "still, while the reels spin")
      })
    }
  ),
  behaviour("reading.still-idle-art", "Waits for what a click set moving, not for a corner that always moves", ["E3"], [
    "Ready.test.ts:581"
  ], async (t) => {
    await t.on(reels(2000, true), async (page, browser) => {
      const { Effect, Frame, Stream } = browser.lib
      // The old library tells what moved before the click by the pictures it took then.
      const capture = t.library === "old"
        ? browser.run(
          Effect.scoped(Effect.flatMap(Frame.capture(page.raw), ({ stream }: any) => Stream.runDrain(stream)))
        )
        : undefined
      await t.sleep(1500)
      await page.click({ x: 200, y: 150 })
      const isStill = await still(t, page, browser, 15_000, true)
      const stopped = await inPage(page, stoppedFor)
      await capture?.cancel()
      t.ok(isStill, "it never became still")
      t.ok(stopped >= 250, `the reels had stopped for ${stopped} ms`)
    })
  }),
  behaviour("reading.still-flash", "A picture that changes and changes back each moment is never still", ["E3"], [
    "Ready.test.ts:349"
  ], async (t) => {
    await t.on(
      html(`<canvas id="c" width="300" height="200"></canvas><script>const g = c.getContext("2d")
      const flash = () => { g.fillStyle = "#fff"; g.fillRect(0, 0, 300, 200); setTimeout(() => { g.fillStyle = "#000"; g.fillRect(0, 0, 300, 200) }, 60) }
      flash(); setInterval(flash, 250)</script>`),
      async (page, browser) => {
        t.is(await still(t, page, browser, 4000), false, "still")
      }
    )
  }),
  behaviour(
    "reading.still-beside-screenshots",
    "Taking screenshots meanwhile doesn't make a moving picture pass for still",
    ["E3"],
    ["Ready.test.ts:39"],
    async (t) => {
      await t.on(
        html(
          `<canvas id="c" width="400" height="200"></canvas><script>const g = c.getContext("2d"); (function draw(now) { g.fillStyle = "hsl(" + Math.round(now) % 360 + ",80%,50%)"; g.fillRect(0, 0, 400, 200); requestAnimationFrame(draw) })(0)</script>`
        ),
        async (page, browser) => {
          let isDone = false
          const waiting = still(t, page, browser, 4000).finally(() => isDone = true)
          while (!isDone) {
            await page.screenshot({ x: 5, y: 5, width: 160, height: 90 })
            await t.sleep(50)
          }
          t.is(await waiting, false, "still")
        }
      )
    }
  ),
  behaviour(
    "reading.still-on-stalled-connection",
    "A connection that stalls for a moment doesn't make a moving picture pass for still",
    ["E3"],
    ["Ready.test.ts:660", "Ready.test.ts:715"],
    async (t) => {
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const between = await relay(chrome.endpoint)
      t.after(between.close)
      await t.on(reels(5000), async (page, browser) => {
        await page.click({ x: 200, y: 150 })
        const waiting = still(t, page, browser, 25_000)
        await t.sleep(600)
        between.pause("from Chrome")
        await t.sleep(1200)
        between.resume()
        t.ok(await waiting, "it became still")
        t.ok(await inPage(page, stoppedFor) >= 300, `the reels had stopped for ${await inPage(page, stoppedFor)} ms`)
      }, { endpoint: between.endpoint })
    }
  ),
  behaviour(
    "reading.still-page-closes",
    "Waiting for a still picture fails once the page is closed, instead of waiting on",
    ["E3"],
    ["Ready.test.ts:745"],
    async (t) => {
      await t.open({}, async (browser) => {
        const site = await t.site({ "/": reels(1000).replace("until = -1", "until = 1e9") })
        const page = await browser.newPage(`${site.origin}/`)
        const waiting = still(t, page, browser, 20_000).then(() => "ended", () => "failed")
        await t.sleep(700)
        await page.close()
        t.is(await Promise.race([waiting, t.sleep(8000).then(() => "waits on")]), "failed")
      })
    }
  ),
  left("reading.near", "Finds a control by whole words near it: a label, a heading, a row", ["C2"], [
    "Find.test.ts:127",
    "Find.test.ts:148"
  ], "A form of query that only the old library has. What it is for, telling equal controls apart, is in reading.row."),
  left("reading.selector", "Reads, finds and waits by CSS selector, and refuses one that is no selector", ["C2"], [
    "Find.test.ts:248",
    "Page.test.ts:134"
  ], "Only the old library takes selectors. The new one takes locators, and `Page.evaluate` for the rest."),
  left("reading.durations", "Refuses to wait for a negative or endless time", ["A5"], [
    "Find.test.ts:209",
    "Ready.test.ts:792",
    "Ready.test.ts:819"
  ], "Waiting takes no duration in the new library: `Effect.timeout` bounds it."),
  left(
    "reading.unmask",
    "Shows what fields hold in the text only if asked",
    ["C2"],
    ["Text.test.ts:63"],
    "An option of the old library. The new one's text never has what a field holds, and `find` gives it."
  ),
  left(
    "reading.ready-behind",
    "A tab that can't be in front is never ready",
    ["A5"],
    ["Ready.test.ts:625"],
    "Only so where the connection refuses to let a tab believe that it is in front, which no Chrome does."
  ),
  behaviour(
    "reading.guard-image-map",
    "A guard is told where a click at a point leads also for a link in a drawing and for a part of a picture",
    ["C2"],
    ["Policy.test.ts:416"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(
        html(
          `<svg width="300" height="100" style="display:block"><a href="/drawn"><rect width="300" height="100" fill="red"/></a></svg>
          <img usemap="#map" width="300" height="100" style="display:block" src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==">
          <map name="map"><area shape="rect" coords="0,0,300,100" href="/mapped" alt="Shop"></map>`
        ),
        async (page, _, site) => {
          await t.fails(page.click({ x: 150, y: 50 }), "refused")
          await t.fails(page.click({ x: 150, y: 150 }), "refused")
          t.is(asked.slice(-2).map(({ address }) => address), [`${site.origin}/drawn`, `${site.origin}/mapped`])
        },
        { guard: refusing(asked) }
      )
    }
  ),
  behaviour(
    "reading.guard-enter-odd",
    "It is told so too with the cursor on a box or a slider, and where the form's first button sends it elsewhere",
    ["C2"],
    ["Policy.test.ts:379", "Policy.test.ts:514"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(
        html(
          `<form action="/orders"><input type="checkbox" id="a" aria-label="A"><input type="radio" id="b" aria-label="B">
          <input type="range" id="c" aria-label="C"><button>Go</button></form>
          <form action="/save"><input id="d" aria-label="D"><input type="image" alt="Pay" formaction="/pay"><button>Save</button></form>`
        ),
        async (page, _, site) => {
          const told: Array<unknown> = []
          for (const id of ["a", "b", "c", "d"]) {
            await inPage(page, `document.getElementById("${id}").focus()`)
            await t.fails(page.press("Enter"), "refused")
            told.push([asked.at(-1)?.name, asked.at(-1)?.address])
          }
          const orders = `${site.origin}/orders`
          t.is(told, [["A", orders], ["B", orders], ["C", orders], ["D", `${site.origin}/pay`]])
        },
        { guard: refusing(asked) }
      )
    }
  ),
  behaviour(
    "reading.guard-where",
    "Of several buttons with the same name, a guard is told which item or dialog each is in",
    ["C2", "A4"],
    ["Policy.test.ts:167"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(
        html(
          `<ul><li>Alex, editor <button>Remove</button></li><li>Sam, owner <button>Remove</button></li></ul>
          <dialog open aria-label="Delete repository" style="position:static"><p>This is for good.</p><button>Remove</button></dialog>`
        ),
        async (page) => {
          for (const one of await page.find({ role: "button", name: "Remove" })) {
            await t.fails(page.click(one), "refused")
          }
          const places = ["Alex", "Sam", "Delete repository"]
          t.is(
            asked.slice(-3).map(({ raw }) => places.filter((place) => JSON.stringify(raw).includes(place))),
            places.map((place) => [place])
          )
        },
        { guard: refusing(asked) }
      )
    }
  )
]
