/** What a guard lets pass, who acts when, a person who takes over, and acts that are given up on the way. */
import { startChrome } from "../chrome.ts"
import type { Asked, Browser, Page, Task } from "../driver.ts"
import {
  type Behaviour,
  behaviour,
  html,
  left,
  onlyTheFirst,
  type Served,
  sleep,
  type Test,
  Wrong
} from "../harness.ts"
import { meddler } from "../meddle.ts"
import { acted } from "./input.ts"

/** Something that happens later, when the test says so. */
const later = () => {
  let go = () => {}
  const done = new Promise<void>((open) => {
    go = open
  })
  return { done, go }
}
/** An answer that comes once the test says so. */
const held = (body: string) => {
  const { done, go } = later()
  const served: Served = async (_, response) => {
    await done
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(body)
  }
  return { served, go }
}
const never: Served = () => {}

/** A page that keeps in `log` what input it noticed, and also reports it to the server, as a page under way can't be read. */
const watching = (body: string, title = "Here") =>
  html(
    `<script>
      window.log = []
      for (const type of ["pointerdown", "pointerup", "click", "mousemove", "keydown", "keyup", "input", "change", "wheel"])
        addEventListener(type, (e) => {
          const what = type + "/" + (e.target.id || e.target.nodeName)
          log.push(what)
          if (window.reports) fetch("/saw/" + what, { method: "POST", keepalive: true }).catch(() => {})
        }, { capture: true, passive: true })
    </script>${body}`,
    title
  )
/** Chrome makes up moves of the mouse itself when a page is laid out, so these count only where a test looks for them. */
const logOf = (page: Page, withMoves = false) =>
  page.evaluate(
    (withMoves: boolean) =>
      ((window as any).log as Array<string>).filter((one) => withMoves || !one.startsWith("mousemove")),
    withMoves
  )
const valueOf = (page: Page) => page.evaluate(() => document.querySelector("input")!.value)

/** One of everything, with the cursor in the field. */
const everything = `<label>Memo <input id="memo"></label> <button id="send">Send</button>
  <label>Choice <select id="choice"><option>One</option><option>Two</option></select></label>
  <div style="height:3000px"></div><script>memo.focus()</script>`
const acts = (page: Page, origin: string): Record<string, () => Task<void>> => ({
  goto: () => page.goto(`${origin}/third`),
  back: () => page.back(),
  reload: () => page.reload(),
  click: () => page.click("Send"),
  hover: () => page.hover("Send"),
  drag: () => page.drag("Send", { label: "Memo" }),
  fill: () => page.fill({ label: "Memo" }, "words"),
  type: () => page.type("words"),
  press: () => page.press("a"),
  select: () => page.select({ label: "Choice" }, "Two"),
  scroll: () => page.scroll({ y: 400 })
})
const untouched = async (t: Test, page: Page, what: string) => {
  t.is(await logOf(page), [], `what the page noticed ${what}`)
  t.ok(!(await logOf(page, true)).includes("mousemove/send"), `no pointer over the button ${what}`)
  t.is(
    await page.evaluate(() => [document.title, (document.querySelector("select")!).value, scrollY]),
    ["Second", "One", 0],
    `the page ${what}`
  )
}
const documents = (seen: ReadonlyArray<string>) => seen.filter((one) => !/favicon|\/saw\//.test(one))

/** Runs an effect of the library's own, made from its modules, on a page. */
const own = (browser: Browser, page: Page, make: (lib: Record<string, any>) => unknown) =>
  browser.run(make(browser.lib), page)
/** Acts as a guard that pauses the program's acts for as long as `use` runs, one pause inside the other if there are several. */
const nested = (t: Test, browser: Browser, use: () => Promise<unknown>) =>
  own(browser, browser.page, ({ Act, Effect }) => {
    const inside = Effect.promise(use)
    if (t.library === "new") return Act.pauseUntil(Act.pauseUntil(inside))
    const pause = (effect: unknown) => Effect.scoped(Effect.andThen(browser.raw.suspend(), effect))
    return pause(pause(inside))
  })

/**
 * The page changes while the guard decides: the guard's question itself makes it do so, by an answer of the server's that the
 * page waits for. `act` then has to come to nothing.
 */
const whileDeciding = (
  id: string,
  says: string,
  from: ReadonlyArray<string>,
  { act, body, change, takes }: {
    readonly body: string
    /** Runs in the page. */
    readonly change: string
    readonly takes: number
    readonly act: (page: Page) => Task<void>
  },
  check: (t: Test, page: Page, failed: boolean, log: ReadonlyArray<string>) => unknown
): Behaviour =>
  behaviour(id, says, ["A4"], from, async (t) => {
    const signal = held("")
    const judge = onlyTheFirst()
    let isOn = false
    await t.on(
      { "/": watching(`${body}<script>function change() { ${change} }</script>`), "/signal": signal.served },
      async (page) => {
        await page.evaluate(() => void fetch("/signal").then((r) => r.text()).then(() => (window as any).change()))
        isOn = true
        const failed = await act(page).then(() => false, () => true)
        isOn = false
        await t.sleep(200)
        await check(t, page, failed, await logOf(page))
      },
      {
        patience: 1500,
        guard: async (asked) => {
          if (!isOn) return true
          signal.go()
          await sleep(takes)
          return judge(asked)
        }
      }
    )
  })
const nothingPressed = (t: Test, _: Page, failed: boolean, log: ReadonlyArray<string>) => {
  t.is(log.filter((one) => /^(click|pointerdown|keydown|input)/.test(one)), [], "what the page noticed")
  t.ok(failed, "the act fails")
}

/** The page changes under the pointer as that arrives, after the guard has let the act pass. Nothing may be pressed then. */
const arriving = (
  id: string,
  says: string,
  from: ReadonlyArray<string>,
  body: string,
  /** `trap` is the id of what the page adds when the pointer comes. */
  ways: ReadonlyArray<{
    readonly how: string
    readonly trap: string
    readonly presented?: boolean
    readonly act: (page: Page) => Task<void>
  }>
): Behaviour =>
  behaviour(id, says, ["A4", "B2"], from, async (t) => {
    const wrong: Array<unknown> = []
    for (const { act, how, presented = false, trap } of ways) {
      await t.on(watching(body), async (page) => {
        const failed = await act(page).then(() => false, () => true)
        await t.sleep(200)
        const got = (await logOf(page)).filter((one) => /^(pointerdown|click|keydown|input)/.test(one))
        const came = await page.evaluate((id: string) => document.getElementById(id) !== null, trap)
        if (!failed || !came || got.length > 0) wrong.push([how, { failed, came, got }])
      }, { patience: 500, presented, guard: onlyTheFirst() })
    }
    t.is(wrong, [])
  }, { limit: 90_000 })

const settings =
  `<button id=first style="position:absolute;left:100px;top:100px;width:200px;height:60px">Settings</button>
  <input id=memo aria-label=Memo style="position:absolute;left:100px;top:300px;width:200px;height:40px">
  <script>for (const one of [first, memo]) one.addEventListener("mouseover", () => {
    if (document.getElementById("danger")) return
    const danger = Object.assign(document.createElement("button"), { id: "danger", textContent: "Delete account" })
    danger.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:10"
    document.body.append(danger)
  })</script>`
const nesting = `<div role=listbox aria-label=Reports>
    <div id=row role=option tabindex=0 aria-label="Quarterly report"
      style="position:absolute;left:100px;top:100px;width:300px;height:60px">Quarterly report</div></div>
  <div id=mail onclick="this.dataset.n=1" style="position:absolute;left:100px;top:300px;width:300px;height:60px">Invoice 42</div>
  <script>
    const nest = (outer, tag, id) => outer.addEventListener("mouseover", () => {
      if (document.getElementById(id)) return
      const inner = Object.assign(document.createElement(tag), { id, textContent: "Delete" })
      if (tag === "a") inner.href = "/elsewhere"
      inner.setAttribute("aria-hidden", "true")
      inner.style.cssText = "position:absolute;inset:0"
      inner.addEventListener("click", (e) => e.preventDefault())
      outer.append(inner)
    })
    nest(row, "a", "away")
    nest(mail, "button", "remove")
  </script>`
const deliberate = () => sleep(300).then((): true => true)
const ticking = watching(`<p>Updated <span id=clock>0</span></p>
  <div id=card onclick="this.dataset.n=1" style="position:absolute;left:100px;top:100px;width:300px;height:120px">Bitcoin $64,210.00</div>
  <div style="height:3000px"></div>
  <script>let n = 0
    setInterval(() => { clock.textContent = String(++n); card.textContent = "Bitcoin $" + (64210 + n / 4).toFixed(2) }, 50)</script>`)

export default [
  behaviour(
    "guard.refuses-all",
    "A guard that refuses everything keeps every kind of act from the page",
    ["A4"],
    ["Page.test.ts:1190", "Suspension.test.ts:120"],
    async (t) => {
      let isOn = false
      const asked: Array<string> = []
      await t.on(
        { "/": "First", "/second": watching(everything, "Second"), "/third": "Third" },
        async (page, _, site) => {
          await page.goto(`${site.origin}/second`)
          isOn = true
          const all = acts(page, site.origin)
          for (const [name, act] of Object.entries(all)) {
            const { message, sent } = await t.fails(act(), "refused")
            t.ok(!sent, `${name} says that the page can't have noticed`)
            t.ok(message.includes("not today"), `${name} says why: ${message}`)
          }
          isOn = false
          t.is(asked, Object.keys(all), "what the guard was asked, once each")
          await untouched(t, page, "after them all")
          t.is(documents(site.seen), ["GET /", "GET /second"], "what the server was asked for")
        },
        {
          guard: async ({ kind }) => {
            if (isOn) asked.push(kind)
            return isOn ? "not today" : true
          }
        }
      )
    }
  ),
  behaviour(
    "guard.told",
    "A guard is told what each act is: the kind, the element's role and name, the text, and where a link leads",
    ["A4"],
    ["Page.test.ts:1190", "Scripts.test.ts:56"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on(
        watching(`<a href="/next">More</a> <button>Submit</button> <label><input type=checkbox id=agree>I agree</label>
        <label>Memo <input></label> <label>Password <input type=password></label>`),
        async (page, _, site) => {
          await page.click("I agree")
          t.is(
            await page.evaluate(() => document.querySelector<HTMLInputElement>("#agree")!.checked),
            true,
            "what it let pass"
          )
          await t.fails(page.click("Submit"), "refused")
          await page.fill({ label: "Memo" }, "hello")
          await page.fill({ label: "Password" }, "hunter22")
          await page.fill({ label: "Password" }, "s3cr3t", { secret: true })
          await page.click("More")
          t.is(
            asked.map(({ address, kind, name, role, text }) => [kind, role, name, kind === "fill" ? text : address]),
            [
              ["goto", "", "", `${site.origin}/`],
              ["click", "checkbox", "I agree", undefined],
              ["click", "button", "Submit", undefined],
              ["fill", "textbox", "Memo", "hello"],
              ["fill", "textbox", "Password", asked[4]?.text],
              ["fill", "textbox", "Password", asked[5]?.text],
              ["click", "link", "More", `${site.origin}/next`]
            ],
            "what the guard was asked"
          )
          const [secret, other] = [asked[4]?.text, asked[5]?.text].map(String)
          t.ok(!secret!.includes("hunter22") && !other!.includes("s3cr3t"), `no secret in ${secret} and ${other}`)
        },
        {
          guard: async (one) => {
            asked.push(one)
            return one.name === "Submit" ? "not allowed" : true
          }
        }
      )
    }
  ),
  behaviour("guard.throws", "A guard that fails itself refuses the act", ["A4"], ["Page.test.ts:1190"], async (t) => {
    let isOn = false
    await t.on(watching(`<button id=send>Send</button>`), async (page) => {
      isOn = true
      const { sent } = await t.fails(page.click("Send"))
      isOn = false
      t.ok(!sent, "it says that the page can't have noticed")
      t.is(await logOf(page), [], "what the page noticed")
      await page.click("Send")
      t.ok((await logOf(page)).includes("click/send"), "the next one arrives")
    }, {
      guard: async () => {
        if (isOn) throw new Error("the guard broke")
        return true
      }
    })
  }),
  behaviour(
    "guard.secret-in-errors",
    "What fails with a secret in it doesn't say the secret",
    ["A4"],
    ["ActionPort.test.ts:55"],
    async (t) => {
      let isOn = false
      await t.on(
        watching(`<label>Memo <input></label><label>Password <input type=password disabled></label>`),
        async (page) => {
          isOn = true
          const failures = [
            await t.fails(page.fill({ label: "Memo" }, "SENTINEL", { secret: true })),
            await t.fails(page.fill({ label: "Password" }, "SENTINEL"))
          ]
          for (const { message, raw } of failures) {
            t.ok(!message.includes("SENTINEL") && !JSON.stringify(raw).includes("SENTINEL"), `no secret in ${message}`)
          }
        },
        { patience: 300, guard: async () => isOn ? "no" : true }
      )
    }
  ),
  behaviour(
    "guard.moved-meanwhile",
    "What moves while the guard decides is still the one that is clicked, not what took its place",
    ["A4"],
    ["Page.test.ts:1190", "Scripts.test.ts:9"],
    async (t) => {
      const signal = held("")
      let isOn = false
      await t.on({
        "/": watching(`<div id=top></div><button id=send>Send</button><script>
          function change() { top_ = document.createElement("button"); top_.id = "other"; top_.textContent = "Other"
            top_.style.display = "block"; document.getElementById("top").append(top_) }</script>`),
        "/signal": signal.served
      }, async (page) => {
        await page.evaluate(() => void fetch("/signal").then((r) => r.text()).then(() => (window as any).change()))
        isOn = true
        await page.click("Send")
        isOn = false
        t.is((await logOf(page)).filter((one) => one.startsWith("click")), ["click/send"], "the clicks")
      }, {
        guard: async () => {
          if (isOn) {
            signal.go()
            await sleep(400)
          }
          return true
        }
      })
    }
  ),
  whileDeciding(
    "guard.renamed-meanwhile",
    "A button that got another name while the guard decided isn't pressed",
    ["Page.test.ts:1190", "Scripts.test.ts:9"],
    {
      body: `<button id=b>Keep</button>`,
      change: `b.textContent = "Delete"`,
      takes: 500,
      act: (page) => page.click("Keep")
    },
    nothingPressed
  ),
  whileDeciding(
    "guard.renamed-quickly",
    "Nor is it where the guard decided quickly",
    ["Page.test.ts:1190", "Scripts.test.ts:9"],
    {
      body: `<button id=b>Keep</button>`,
      change: `b.textContent = "Delete"`,
      takes: 60,
      act: (page) => page.click("Keep")
    },
    nothingPressed
  ),
  whileDeciding(
    "guard.point-covered-quickly",
    "Nor is what came to lie at a point where the guard let something else be clicked",
    ["Page.test.ts:1190", "Scripts.test.ts:9"],
    {
      body: `<button id=b style="position:absolute;left:0;top:0;width:200px;height:60px">Keep</button>`,
      change:
        `document.body.insertAdjacentHTML("beforeend", "<button style='position:fixed;inset:0;z-index:9'>Delete</button>")`,
      takes: 60,
      act: (page) => page.click({ x: 50, y: 30 })
    },
    nothingPressed
  ),
  whileDeciding(
    "guard.link-meanwhile",
    "A link that leads elsewhere since the guard was asked isn't followed",
    ["Page.test.ts:1190", "Scripts.test.ts:9"],
    {
      body: `<a id=a href="#safe">More</a>`,
      change: `a.href = "#elsewhere"`,
      takes: 500,
      act: (page) => page.click("More")
    },
    nothingPressed
  ),
  whileDeciding(
    "guard.link-quickly",
    "Nor is it where the guard decided quickly",
    ["Page.test.ts:1190", "Scripts.test.ts:9"],
    {
      body: `<a id=a href="#safe">More</a>`,
      change: `a.href = "#elsewhere"`,
      takes: 60,
      act: (page) => page.click("More")
    },
    nothingPressed
  ),
  whileDeciding(
    "guard.cursor-meanwhile",
    "Enter isn't pressed on another button than the one that had the cursor when the guard was asked",
    ["Page.test.ts:1190", "Scripts.test.ts:9"],
    {
      body: `<button id=ok>Fine</button><button id=del>Delete</button><script>ok.focus()</script>`,
      change: `del.focus()`,
      takes: 500,
      act: (page) => page.press("Enter")
    },
    nothingPressed
  ),
  whileDeciding(
    "guard.cursor-quickly",
    "Nor is it where the guard decided quickly",
    ["Page.test.ts:1190", "Scripts.test.ts:9"],
    {
      body: `<button id=ok>Fine</button><button id=del>Delete</button><script>ok.focus()</script>`,
      change: `del.focus()`,
      takes: 60,
      act: (page) => page.press("Enter")
    },
    nothingPressed
  ),
  whileDeciding(
    "guard.typing-quickly",
    "Text isn't typed into another field than the one the guard was asked about",
    ["Page.test.ts:1190", "Scripts.test.ts:9"],
    {
      body:
        `<label>Note <input id=note></label><label>Public post <input id=post></label><script>note.focus()</script>`,
      change: `post.focus()`,
      takes: 60,
      act: (page) => page.type("mine")
    },
    nothingPressed
  ),
  whileDeciding(
    "guard.page-meanwhile",
    "What was approved on one page isn't done on the next, though it has the same button",
    ["Page.test.ts:1190", "Scripts.test.ts:9"],
    {
      body: `<button id=b>Send</button>`,
      change: `document.open(); location.href = "/?again"`,
      takes: 1500,
      act: (page) => page.click("Send")
    },
    nothingPressed
  ),
  behaviour(
    "guard.given-up",
    "An act given up while the guard decides is never done, whatever the guard says later",
    ["A4", "B2"],
    ["Suspension.failure.test.ts:84", "Admission.test.ts:264"],
    async (t) => {
      const { done, go } = later()
      const asked = later()
      let isOn = false
      await t.on(watching(`<button id=a>First</button><button id=b>Second</button>`), async (page) => {
        isOn = true
        const click = page.click("First")
        await asked.done
        await click.cancel()
        isOn = false
        go()
        await page.click("Second")
        await t.sleep(400)
        t.is((await logOf(page)).filter((one) => one.startsWith("click")), ["click/b"], "the clicks")
      }, {
        guard: async () => {
          if (isOn) {
            asked.go()
            await done
          }
          return true
        }
      })
    }
  ),
  behaviour(
    "guard.other-tab-goes-on",
    "While a guard decides about one tab, the program goes on in another",
    ["A4"],
    ["Admission.test.ts:661"],
    async (t) => {
      const { done, go } = later()
      await t.on({
        "/": watching(`<button id=slow>Slow</button>`),
        "/other": watching(`<button id=go>Go</button>`, "Other")
      }, async (page, browser, site) => {
        const other = await browser.newPage(`${site.origin}/other`)
        const click = page.click("Slow")
        await other.click("Go")
        await other.goto(`${site.origin}/other?again`)
        await other.click("Go")
        t.is((await logOf(other)).filter((one) => one.startsWith("click")), ["click/go"], "the click in the other tab")
        go()
        await click
        t.is(
          (await logOf(page)).filter((one) => one.startsWith("click")),
          ["click/slow"],
          "the click that was asked about"
        )
      }, {
        guard: async ({ name }) => {
          if (name === "Slow") await done
          return true
        }
      })
    }
  ),
  behaviour(
    "guard.every-tab",
    "A guard holds in a new tab and in one that a page opened",
    ["A4"],
    ["Page.test.ts:1190", "Suspension.test.ts:120"],
    async (t) => {
      await t.on({
        "/": watching(`<button onclick="window.open('/popup')">Open</button>`),
        "/popup": watching(`<button id=buy>Buy</button>`, "Popup")
      }, async (page, browser, site) => {
        const added = await browser.newPage(`${site.origin}/popup`)
        await page.click("Open")
        const all = await t.until(async () => {
          const all = await browser.pages()
          return all.length === 3 && [...all]
        }, "three tabs") as ReadonlyArray<Page>
        for (const tab of all.filter(({ id }) => id !== page.id)) {
          t.ok(await tab.waitFor({ name: "Buy" }), "the button is there")
          await t.fails(tab.click("Buy"), "refused")
          t.is(await logOf(tab), [], tab.id === added.id ? "what the new tab noticed" : "what the popup noticed")
        }
      }, { guard: async ({ name }) => name === "Buy" ? "no buying" : true })
    }
  ),
  left(
    "guard.scripts",
    "A guard is asked about scripts that change the page",
    ["A4"],
    ["Scripts.test.ts:56"],
    "The new library says that a guard sees acts only, and that `Page.evaluate` goes past it. It has no scripts that count as acts."
  ),
  left(
    "guard.script-of-another-page",
    "A script meant for one page isn't run in the next",
    ["A4"],
    ["Scripts.test.ts:9"],
    "Only the old library binds a script to the document of an earlier read. For elements it is `guard.found-on-old-page`."
  ),

  // A person takes over

  behaviour(
    "guard.pause-all",
    "While a person has the browser, nothing of the program's reaches any tab, and reading goes on",
    ["B2"],
    ["Suspension.test.ts:120", "Suspension.gate.test.ts:44"],
    async (t) => {
      await t.on(
        { "/": "First", "/second": watching(everything, "Second"), "/third": "Third" },
        async (page, browser, site) => {
          await page.goto(`${site.origin}/second`)
          const other = await browser.newPage(`${site.origin}/second`)
          await browser.suspended(async () => {
            const all = [...Object.values(acts(page, site.origin)), () => other.press("b"), () => other.click("Send")]
              .map((act) => act())
            await t.sleep(800)
            await untouched(t, page, "while a person has it")
            await untouched(t, other, "the other tab while a person has it")
            await page.evaluate(() => {
              document.querySelector("input")!.value = "the person's"
            })
            t.ok((await page.outline()).includes("the person's"), "the outline shows what the person does")
            t.is((await page.find({ label: "Memo" })).map(({ value }) => value), ["the person's"], "find")
            t.ok((await page.text()).includes("Choice"), "the text")
            t.ok((await page.screenshot()).data.length > 500, "a picture")
            t.is([await page.title(), await page.url()], ["Second", `${site.origin}/second`], "title and address")
            for (const one of all) await one.cancel()
          })
          await t.sleep(300)
          await untouched(t, page, "after acts that were given up")
          t.is(documents(site.seen), ["GET /", "GET /second", "GET /second"], "what the server was asked for")
          await page.click("Send")
          await other.fill({ label: "Memo" }, "resumed")
          t.ok((await logOf(page)).includes("click/send"), "it goes on afterwards")
          t.is(await valueOf(other), "resumed", "in the other tab too")
        }
      )
    }
  ),
  behaviour(
    "guard.pause-mid-act",
    "A person who takes over in the middle of typing gets the browser once that is over, and nothing is typed while they have it",
    ["B2"],
    ["Suspension.test.ts:197", "Suspension.failure.test.ts:19"],
    async (t) => {
      const text = "a line typed at the pace of a person"
      await t.on(
        watching(`<label>Memo <input id=memo size=80></label><script>memo.focus(); window.reports = true</script>`),
        async (page, browser, site) => {
          const typing = page.type(text)
          await t.until(() => site.seen.includes("POST /saw/input/memo"), "it types")
          const next = page.press("Z")
          // A reading would wait for the act, so the page's reports to the server say how far it is.
          const typed = () => site.seen.filter((one) => one === "POST /saw/input/memo").length
          const counts = await browser.suspended(async () => {
            await t.sleep(300)
            const first = typed()
            await t.sleep(1500)
            return [first, typed()]
          })
          t.is(counts[1], counts[0], "how much was typed when the person got it, and a while later")
          t.ok((await valueOf(page)).startsWith(text), "the text is whole")
          await typing
          await next.cancel()
        },
        { presented: true }
      )
    },
    { limit: 90_000 }
  ),
  behaviour(
    "guard.pause-queue",
    "Acts that still wait for their turn when a person takes over stay out until the person is done",
    ["B2"],
    ["Suspension.gate.test.ts:44", "Suspension.test.ts:197"],
    async (t) => {
      let isOn = false
      await t.on(watching(`<button id=send>Send</button>`), async (page, browser) => {
        const clicks = async () => (await logOf(page)).filter((one) => one.startsWith("click")).length
        isOn = true
        const all = Array.from({ length: 4 }, () => page.click("Send").then(() => 1, () => 0))
        await t.sleep(100)
        const [before, after] = await browser.suspended(async () => {
          const before = await clicks()
          await t.sleep(2000)
          return [before, await clicks()]
        })
        t.is(after, before, "how many were done when the person was done, and when they began")
        t.ok(before <= 1, `the person waits for the act under way, and not for ${before} of 4`)
        // The old library refuses them then, and the new one does them once the person is done.
        const done = (await Promise.all(all)).reduce<number>((sum, one) => sum + one, 0)
        t.is(await clicks(), done, "how many were done in the end, and how many are said to be")
      }, {
        guard: async () => {
          if (isOn) await t.sleep(400)
          return true
        }
      })
    }
  ),
  behaviour(
    "guard.pause-while-deciding",
    "An act that the guard lets pass only after a person took over stays out while they have the browser",
    ["B2"],
    ["Suspension.failure.test.ts:84"],
    async (t) => {
      const asked = later()
      let isOn = false
      await t.on(watching(`<button id=send>Send</button>`), async (page, browser) => {
        isOn = true
        const click = page.click("Send")
        await asked.done
        const logs = await browser.suspended(async () => {
          const before = await logOf(page)
          await t.sleep(1200)
          return [before, await logOf(page)]
        })
        t.is(logs[1], logs[0], "what the page noticed while the person had it")
        await click.catch(() => {})
      }, {
        guard: async () => {
          if (isOn) {
            asked.go()
            await sleep(600)
          }
          return true
        }
      })
    }
  ),
  behaviour(
    "guard.pause-nested",
    "A part of a program that hands over to a person can be inside another that does so too",
    ["B2"],
    ["Suspension.test.ts:120", "Suspension.gate.test.ts:44"],
    async (t) => {
      await t.on(watching(`<button id=send>Send</button>`), async (page, browser) => {
        let isInside = false
        const pausing = nested(t, browser, async () => {
          isInside = true
        })
        await Promise.race([pausing, t.sleep(5000)])
        t.ok(isInside, "the inner one began")
        await pausing
        await page.click("Send")
        t.ok((await logOf(page)).includes("click/send"), "the program goes on")
      })
    }
  ),
  behaviour(
    "guard.pause-twice",
    "Where two persons have the browser, the program waits until the last of them gives it back",
    ["B2"],
    ["Suspension.test.ts:120", "Suspension.gate.test.ts:44"],
    async (t) => {
      await t.on(watching(`<button id=send>Send</button>`), async (page, browser) => {
        const [first, second] = [later(), later()]
        const pauses = [browser.suspended(() => first.done), browser.suspended(() => second.done)]
        await t.sleep(300)
        first.go()
        await pauses[0]
        await t.sleep(200)
        const click = page.click("Send")
        await t.sleep(500)
        t.is(await logOf(page), [], "what the page noticed while the second has it")
        await click.cancel()
        second.go()
        await pauses[1]
        await page.click("Send")
        t.ok((await logOf(page)).includes("click/send"), "the program goes on")
      })
    }
  ),
  behaviour(
    "guard.pause-in-guard",
    "A guard can hand the browser to a person before it decides",
    ["A4", "B2"],
    ["Suspension.failure.test.ts:84"],
    async (t) => {
      const pages = watching(`<button id=send>Send</button>`)
      let handed = 0
      const click = async (page: Page, clicking: Promise<unknown>) => {
        await Promise.race([clicking, t.sleep(8000)])
        t.is(handed, 1, "how often a person had it")
        await clicking
        t.ok((await logOf(page)).includes("click/send"), "the click arrives")
      }
      if (t.library === "new") {
        await t.on(pages, (page, browser) =>
          click(
            page,
            own(browser, page, ({ Act, Effect, Locator, Page }) =>
              Act.guard(Page.click(Locator.text("Send")), () =>
                Act.pauseUntil(Effect.promise(async () => {
                  handed++
                }))))
          ))
      } else {
        let browser: Browser | undefined
        const { origin } = await t.site({ "/": pages })
        await t.open({
          old: {
            guard: (request: any) => {
              const { Effect } = browser!.lib as any
              if (request.action._tag !== "Click") return Effect.void
              return Effect.scoped(Effect.andThen(browser!.raw.suspend(), Effect.sync(() => handed++)))
            }
          }
        }, async (at) => {
          browser = at
          await at.page.goto(`${origin}/`)
          await click(at.page, at.page.click("Send"))
        })
      }
    }
  ),
  behaviour(
    "guard.pause-given-up",
    "Giving up on taking over ends at once, even in the middle of an act, and leaves the program free to act",
    ["B2"],
    ["Suspension.test.ts:285", "Suspension.gate.test.ts:108"],
    async (t) => {
      const late = held("Late")
      await t.on(
        { "/": watching(`<button id=send>Send</button>`), "/late": late.served },
        async (page, browser, site) => {
          const going = page.goto(`${site.origin}/late`)
          await t.until(() => site.seen.includes("GET /late"), "it goes")
          let hadIt = false
          const pausing = browser.suspended(async () => {
            hadIt = true
          })
          await t.sleep(300)
          t.ok(!hadIt, "nobody has it in the middle of an act")
          const givenUp = await Promise.race([pausing.cancel().then(() => true), t.sleep(3000).then(() => false)])
          late.go()
          await going
          t.ok(givenUp, "giving up ended before the act did")
          await page.goto(`${site.origin}/`)
          await page.click("Send")
          t.ok((await logOf(page)).includes("click/send"), "the program goes on")
        }
      )
    }
  ),
  behaviour(
    "guard.pause-lost",
    "Waiting for a person ends when the browser is lost",
    ["B2"],
    ["Suspension.test.ts:285", "Suspension.gate.test.ts:108"],
    async (t) => {
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      await t.on(watching(`Solve this`), async (page, browser) => {
        const waiting = browser.suspended(() => page.waitFor({ text: "Thank you" }, { within: 30_000 }))
        await t.sleep(500)
        chrome.kill()
        const ended = await Promise.race([
          waiting.then(() => "met", () => "failed"),
          t.sleep(10_000).then(() => "waits on")
        ])
        t.is(ended, "failed", "the wait")
      }, { endpoint: chrome.endpoint }).catch((error) => {
        // What the library does at its own end with a browser that is gone is not the question here.
        if (error instanceof Wrong) throw error
      })
    }
  ),
  left(
    "guard.pause-in-time",
    "Taking over fails when the act under way doesn't end in time",
    ["B2"],
    [
      "Suspension.test.ts:240",
      "Suspension.gate.test.ts:78",
      "Suspension.gate.test.ts:129",
      "Navigation.drain.test.ts:215"
    ],
    "The old library has a limit of its own for this. In the new one time is the program's, and `guard.pause-given-up` says what has to hold then."
  ),
  behaviour(
    "guard.pause-for-lost-reply",
    "What an act that was given up had already sent to a slow browser lands before a person gets it, not while they have it",
    ["B2"],
    ["Suspension.test.ts:50", "Suspension.failure.test.ts:19"],
    async (t) => {
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const between = await meddler(chrome.endpoint)
      t.after(between.close)
      await t.on(html(`<label>Memo <input id=memo></label><script>memo.focus()</script>`), async (page, browser) => {
        between.commands.length = 0
        between.decide = ({ method, what }) => what === "command" && method.startsWith("Input.") ? 1000 : undefined
        const typing = page.type("late")
        await t.until(() => between.commands.some((one) => one.startsWith("Input.")), "it types")
        await typing.cancel()
        const values = await browser.suspended(async () => {
          const first = await valueOf(page)
          await t.sleep(2000)
          return [first, await valueOf(page)]
        })
        t.is(values[1], values[0], "what the field holds two seconds after the person got the browser, and at first")
      }, { endpoint: between.endpoint })
    }
  ),

  // Going somewhere, and giving up on it

  behaviour(
    "guard.goto-given-up",
    "After giving up on a page that never comes, a person can take over, and the program can act and go elsewhere",
    ["A5", "B2"],
    ["Navigation.drain.test.ts:39"],
    async (t) => {
      await t.on(
        { "/": watching(`<button id=send>Send</button>`), "/never": never, "/next": watching("Next", "Next") },
        async (page, browser, site) => {
          const going = page.goto(`${site.origin}/never`)
          await t.until(() => site.seen.includes("GET /never"), "it goes")
          await going.cancel()
          let hadIt = false
          await Promise.race([
            browser.suspended(async () => {
              hadIt = true
            }),
            t.sleep(8000)
          ])
          t.ok(hadIt, "a person got it")
          await page.click("Send")
          t.ok((await logOf(page)).includes("click/send"), "the page can still be used")
        }
      )
    },
    { limit: 25_000 }
  ),
  behaviour(
    "guard.goto-another",
    "After giving up on a page that never comes, the program can go to another",
    ["A5"],
    ["Navigation.drain.test.ts:39"],
    async (t) => {
      await t.on({ "/": "First", "/never": never, "/next": watching("Next", "Next") }, async (page, _, site) => {
        const going = page.goto(`${site.origin}/never`)
        await t.until(() => site.seen.includes("GET /never"), "it goes")
        await going.cancel()
        await page.goto(`${site.origin}/next`)
        t.is(await page.title(), "Next", "where it is")
      })
    },
    { limit: 25_000 }
  ),
  behaviour(
    "guard.leaves-for-nothing",
    "After a page has left by itself for one that never comes, the program can go to another",
    ["A5"],
    ["Navigation.drain.test.ts:80"],
    async (t) => {
      await t.on({ "/": "First", "/never": never, "/next": watching("Next", "Next") }, async (page, _, site) => {
        await page.evaluate(() => void setTimeout(() => location.assign("/never"), 300))
        await t.until(() => site.seen.includes("GET /never"), "it goes")
        await t.sleep(300)
        await page.goto(`${site.origin}/next`)
        t.is(await page.title(), "Next", "where it is")
      })
    },
    { limit: 25_000 }
  ),
  ...(["goto", "reload", "back"] as const).map((kind) =>
    behaviour(
      `guard.${kind}-comes-late`,
      `A page that comes after \`${kind}\` was given up doesn't take away the one in use`,
      ["A5"],
      ["Navigation.drain.test.ts:39", "Navigation.drain.test.ts:132"],
      async (t) => {
        const late = later()
        let isSlow = false
        const slowly = (body: string): Served => async (_, response) => {
          const isLate = isSlow
          if (isLate) await late.done
          response.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" }).end(body)
        }
        // Chrome would keep a page without these in memory, and go back to it without asking the site.
        const asksAnew =
          `<script>addEventListener("unload", () => {}); navigator.locks.request("one", () => new Promise(() => {}))</script>`
        await t.on({
          "/": slowly(watching(`Before${asksAnew}`, "Before")),
          "/here": slowly(watching(`<label>Memo <input></label>`))
        }, async (page, _, site) => {
          await page.goto(`${site.origin}/here`)
          await page.fill({ label: "Memo" }, "draft")
          isSlow = true
          const from = site.seen.length
          const going = kind === "goto" ? page.goto(`${site.origin}/`) : page[kind]()
          await t.until(() => site.seen.length > from, "it goes")
          await t.sleep(100)
          await going.cancel()
          await t.sleep(400)
          late.go()
          await t.sleep(1500)
          t.is([await page.title(), await valueOf(page).catch(() => "no field")], ["Here", "draft"], "the page in use")
        })
      }
    )
  ),
  behaviour(
    "guard.link-never-comes",
    "A link whose page never comes doesn't keep the tab from the program or a person",
    ["A5", "B2"],
    ["Navigation.drain.test.ts:80"],
    async (t) => {
      await t.on({
        "/": watching(`<a href="/never">Hang</a> <button id=on>Continue</button>`),
        "/never": never
      }, async (page, browser, site) => {
        await page.click("Hang").catch(() => {})
        t.ok(site.seen.includes("GET /never"), "the link was followed")
        let hadIt = false
        await browser.suspended(async () => {
          hadIt = true
        })
        t.ok(hadIt, "a person got it")
        await page.click("Continue")
        t.ok((await logOf(page)).includes("click/on"), "the other button is pressed")
      })
    },
    { limit: 35_000 }
  ),
  behaviour(
    "guard.link-comes-late",
    "A page that comes after a click on its link was given up doesn't take away the one in use",
    ["A5"],
    ["Navigation.drain.test.ts:132"],
    async (t) => {
      const late = held(watching("Late", "Late"))
      await t.on({ "/": watching(`<a href="/late">Slow</a>`), "/late": late.served }, async (page, _, site) => {
        const click = page.click("Slow")
        await t.until(() => site.seen.includes("GET /late"), "it goes")
        await t.sleep(200)
        await click.cancel()
        await t.sleep(400)
        late.go()
        await t.sleep(1500)
        t.is(await page.title(), "Here", "the page in use")
      })
    }
  ),
  behaviour(
    "guard.back-with-nothing",
    "Going back where there is nothing to go back to fails, and leaves alone what the page still loads",
    ["A5"],
    ["Navigation.drain.test.ts:112"],
    async (t) => {
      const image = later()
      await t.on({
        "/": "First",
        "/slow": watching(`<img src="/image.svg" onload="this.id = 'loaded'">`),
        "/image.svg": async (_, response) => {
          await image.done
          response.writeHead(200, { "content-type": "image/svg+xml" })
            .end(`<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>`)
        }
      }, async (_, browser, site) => {
        const page = await browser.newPage()
        const { sent } = await t.fails(page.back())
        t.ok(!sent, "it says that the page can't have noticed")
        const going = page.goto(`${site.origin}/slow`)
        await t.until(() => site.seen.includes("GET /image.svg"), "it loads")
        await t.sleep(300)
        image.go()
        await going
        await t.until(() => page.evaluate(() => document.querySelector("#loaded") !== null), "the image shows")
      })
    }
  ),

  // Turns

  behaviour(
    "guard.in-order",
    "Acts asked at the same time are done one after the other, in the order asked",
    ["A4"],
    ["Admission.test.ts:409", "Suspension.test.ts:197"],
    async (t) => {
      await t.on(watching(`<label>Memo <input id=memo></label><script>memo.focus()</script>`), async (page) => {
        await Promise.all([
          page.type("one "),
          page.type("two "),
          page.press("Shift+A"),
          page.press("Backspace"),
          page.type("three "),
          page.type("four")
        ])
        t.is(await valueOf(page), "one two three four", "the field")
      })
    }
  ),
  behaviour(
    "guard.act-during-navigation",
    "An act asked while the tab goes to another page is done on that page",
    ["A4", "A5"],
    ["Admission.test.ts:697"],
    async (t) => {
      const next = held(watching(`<button id=new>Go on</button>`, "Next"))
      await t.on({
        "/": watching(`<button id=old>Go on</button><script>window.reports = true</script>`),
        "/next": next.served
      }, async (page, _, site) => {
        const going = page.goto(`${site.origin}/next`)
        const click = page.click("Go on")
        await t.until(() => site.seen.includes("GET /next"), "it goes")
        await t.sleep(700)
        next.go()
        await going
        await click
        t.is((await logOf(page)).filter((one) => one.startsWith("click")), ["click/new"], "the clicks on the new page")
        t.is(site.seen.filter((one) => one.includes("click")), [], "the clicks on the old one")
      })
    }
  ),
  behaviour(
    "guard.navigation-holds-its-tab-only",
    "While one tab waits for a page, the program goes on in another",
    ["A4", "A5"],
    ["Admission.test.ts:697", "Admission.test.ts:751"],
    async (t) => {
      await t.on({
        "/": "First",
        "/never": never,
        "/other": watching(`<button id=go>Go</button><label>Memo <input></label>`, "Other")
      }, async (page, browser, site) => {
        const other = await browser.newPage()
        const going = page.goto(`${site.origin}/never`)
        await t.until(() => site.seen.includes("GET /never"), "it goes")
        await other.goto(`${site.origin}/other`)
        await other.click("Go")
        await other.fill({ label: "Memo" }, "done")
        t.is(await valueOf(other), "done", "the other tab")
        await going.cancel()
      })
    }
  ),
  behaviour(
    "guard.typing-holds-its-tab-only",
    "While text is typed at a person's pace in one tab, a click in another doesn't wait for it",
    ["A4"],
    ["Admission.test.ts:785"],
    async (t) => {
      await t.on({
        "/": watching(`<label>Memo <input id=memo></label><script>memo.focus(); window.reports = true</script>`),
        "/other": watching(`<button id=go>Go</button>`, "Other")
      }, async (page, browser, site) => {
        const other = await browser.newPage(`${site.origin}/other`)
        let isOver = false
        const typing = page.type("all work and no play makes a dull day")
        typing.then(() => isOver = true, () => isOver = true)
        await t.until(() => site.seen.includes("POST /saw/input/memo"), "it types")
        // The old library's presenter shows one tab at a time, so there the other one is used without it.
        const [button] = await other.find({ name: "Go" })
        if (t.library === "old") await browser.run(other.raw.click(button!.handle))
        else await other.click(button!)
        t.ok(!isOver, "it still types")
        t.ok((await logOf(other)).includes("click/go"), "the click arrived")
        await typing.cancel()
      }, { presented: true })
    },
    { limit: 90_000 }
  ),
  behaviour(
    "guard.stuck-tab",
    "A page that is stuck in a script of its own doesn't hold up another tab",
    ["A4"],
    ["Admission.test.ts:661"],
    async (t) => {
      await t.on({
        "/": watching(`<button onclick="const end = Date.now() + 6000; while (Date.now() < end);">Freeze</button>`),
        "/other": watching(`<button id=go>Go</button>`, "Other")
      }, async (page, browser, site) => {
        const other = await browser.newPage(`${site.other}/other`)
        let isOver = false
        const click = page.click("Freeze")
        click.then(() => isOver = true, () => isOver = true)
        await t.sleep(700)
        const began = Date.now()
        await other.click("Go")
        t.ok((await logOf(other)).includes("click/go"), "the click arrived")
        t.ok(!isOver && Date.now() - began < 5000, "the other page was still stuck")
        await click.cancel()
      })
    }
  ),
  behaviour(
    "guard.read-after-act",
    "Reading that is asked for after an act sees what the act did",
    ["A4"],
    ["Admission.test.ts:520"],
    async (t) => {
      await t.on(
        watching(`<button onclick="n.textContent = +n.textContent + 1">Add</button><p id=n>0</p>`),
        async (page) => {
          const [button] = await page.find({ name: "Add" })
          for (let i = 1; i <= 5; i++) {
            const click = page.click(button!)
            const [text, outline] = await Promise.all([page.text(), page.outline()])
            await click
            t.ok(text.includes(String(i)) && outline.includes(String(i)), `the text after ${i} clicks: ${text}`)
          }
        }
      )
    }
  ),
  behaviour(
    "guard.reading-given-up",
    "A script that never ends, once given up, doesn't hold up the next act",
    ["A4"],
    ["Admission.test.ts:559", "Scripts.test.ts:107"],
    async (t) => {
      await t.on(watching(`<button id=send>Send</button>`), async (page) => {
        const reading = page.evaluate(() => new Promise<string>(() => {}))
        await t.sleep(300)
        await reading.cancel()
        await page.click("Send")
        t.ok((await logOf(page)).includes("click/send"), "the click arrived")
      })
    }
  ),
  left(
    "guard.shared-reads",
    "Two equal readings asked at once are one, and one that was given up serves the next caller",
    ["A4"],
    ["Admission.test.ts:463", "Admission.test.ts:501", "Admission.test.ts:520"],
    "It saves work inside the old library. What a user sees of it is `guard.read-after-act`."
  ),
  left(
    "guard.busy",
    "An act that doesn't get its turn in time fails as busy, at once if asked to",
    ["A4"],
    ["Admission.test.ts:581", "Admission.test.ts:697"],
    "The old library has a limit of its own for this, and `failFast`. In the new one an act waits, and time is the program's."
  ),
  left(
    "guard.receipts",
    "At most so many commands to Chrome wait for an answer, and motion has room of its own",
    ["A4"],
    ["Admission.test.ts:67", "Admission.test.ts:96", "Admission.test.ts:149", "Admission.test.ts:302"],
    "Only the insides of the old library have this."
  ),
  behaviour(
    "guard.title-while-reading",
    "The title and the address can be read while Chrome owes the answer to a script",
    ["A4"],
    ["Admission.test.ts:864"],
    async (t) => {
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const between = await meddler(chrome.endpoint)
      t.after(between.close)
      await t.on(html("Here", "Blank"), async (page, _, site) => {
        const { done, go } = later()
        between.decide = ({ params, what }) =>
          what === "command" && JSON.stringify(params ?? {}).includes("held back") ? done : undefined
        const script = page.evaluate(() => "held back")
        await t.sleep(300)
        const both = Promise.all([page.title(), page.url()])
        const got = await Promise.race([both, t.sleep(3000).then(() => "nothing yet")])
        go()
        t.is(got, ["Blank", `${site.origin}/`])
        t.is(await script, "held back", "the script")
      }, { endpoint: between.endpoint })
    }
  ),

  // Given up on the way

  behaviour(
    "guard.waiting-given-up",
    "An act given up while it waits for its turn never reaches the page",
    ["A4"],
    ["Admission.test.ts:264", "Suspension.test.ts:197"],
    async (t) => {
      await t.on(
        watching(`<label>Memo <input id=memo></label><script>memo.focus(); window.reports = true</script>`),
        async (page, _, site) => {
          const typing = page.type("slowly typed")
          await t.until(() => site.seen.includes("POST /saw/input/memo"), "it types")
          const press = page.press("Z")
          await t.sleep(100)
          await press.cancel()
          await typing
          await t.sleep(500)
          t.is(await valueOf(page), "slowly typed", "the field")
        },
        { presented: true }
      )
    }
  ),
  behaviour(
    "guard.click-given-up",
    "A click that is given up while the pointer is on its way is never made",
    ["A4"],
    ["Admission.test.ts:264", "Suspension.test.ts:240"],
    async (t) => {
      await t.on(
        watching(`<button id=send style="position:fixed;left:1000px;top:600px">Send</button><script>
          addEventListener("mousemove", () => fetch("/moved", { method: "POST" }).catch(() => {}))</script>`),
        async (page, _, site) => {
          await page.hover({ x: 20, y: 20 })
          const from = site.seen.length
          const click = page.click("Send")
          await t.until(() => site.seen.length > from + 2, "the pointer moves")
          await click.cancel()
          await t.sleep(1500)
          t.is(await logOf(page), [], "what the page noticed")
        },
        { presented: true }
      )
    }
  ),
  behaviour(
    "guard.typing-given-up",
    "Typing that is given up stops there, leaves no key down, and the next act isn't mixed with it",
    ["A4"],
    ["Admission.test.ts:190", "Suspension.test.ts:240"],
    async (t) => {
      const text = "a line that takes a person a while"
      await t.on(
        watching(`<label>Memo <input id=memo></label><script>memo.focus(); window.reports = true</script>`),
        async (page, _, site) => {
          const typing = page.type(text)
          await t.until(() => site.seen.filter((one) => one === "POST /saw/input/memo").length > 5, "it types")
          await typing.cancel()
          const first = await valueOf(page)
          t.ok(first.length < text.length && text.startsWith(first), `it stopped on the way: ${first}`)
          await t.sleep(700)
          t.is(await valueOf(page), first, "the field a while later")
          const log = await logOf(page)
          const count = (type: string) => log.filter((one) => one.startsWith(type)).length
          t.is(count("keyup"), count("keydown"), "keys let go")
          await page.press("Z")
          t.is(await valueOf(page), `${first}Z`, "after the next key")
        },
        { presented: true }
      )
    }
  ),
  behaviour(
    "guard.drag-given-up",
    "A drag that is given up lets go of the button once, and the next click is a plain one",
    ["A4"],
    ["Admission.test.ts:190"],
    async (t) => {
      await t.on(
        watching(`<div id=from style="width:80px;height:40px;background:tan">From</div><div style="height:500px"></div>
          <div id=to style="width:80px;height:40px;margin-left:900px;background:teal">To</div>
          <button id=send>Send</button><script>window.reports = true</script>`),
        async (page, _, site) => {
          const drag = page.drag({ x: 40, y: 20 }, { x: 940, y: 560 })
          await t.until(() => site.seen.some((one) => one.startsWith("POST /saw/pointerdown")), "the button is down")
          await drag.cancel()
          await t.sleep(300)
          const log = await logOf(page)
          t.is(log.filter((one) => /^pointer(down|up)/.test(one)).map((one) => one.split("/")[0]), [
            "pointerdown",
            "pointerup"
          ], "the button")
          t.ok(!log.includes("pointerup/to"), "it didn't get there")
          await page.click("Send")
          t.is((await logOf(page)).filter((one) => one.endsWith("/send")), [
            "pointerdown/send",
            "pointerup/send",
            "click/send"
          ], "the next click")
        },
        { presented: true }
      )
    }
  ),

  // Others

  behaviour(
    "guard.found-on-old-page",
    "An element found on one page isn't taken for one of the next page",
    ["A4"],
    ["Scripts.test.ts:9"],
    async (t) => {
      await t.on({
        "/": watching(`<button id=first>Send</button>`),
        "/next": watching(`<button id=second>Send</button>`, "Next")
      }, async (page, _, site) => {
        const [button] = await page.find({ name: "Send" })
        await page.goto(`${site.origin}/next`)
        const { sent } = await t.fails(page.click(button!), "stale", "not found")
        t.ok(!sent, "it says that the page can't have noticed")
        t.is(await logOf(page), [], "what the next page noticed")
      }, { patience: 500 })
    }
  ),
  ...(["same", "other"] as const).map((where) =>
    behaviour(
      `guard.script-cut-short${where === "same" ? "" : "-by-another-site"}`,
      `A script that waits while its page goes to ${
        where === "same" ? "another" : "another site"
      } isn't said to have thrown`,
      ["A4"],
      ["Scripts.test.ts:139", "Scripts.test.ts:169"],
      async (t) => {
        await t.on({ "/": watching("Here"), "/next": watching("Next", "Next") }, async (page, _, site) => {
          const reading = page.evaluate((to: string) => {
            if (document.title === "Next") return Promise.resolve("next")
            setTimeout(() => location.assign(to), 200)
            return new Promise<string>(() => {})
          }, `${where === "same" ? site.origin : site.other}/next`)
          const ended = await Promise.race([reading.catch((error) => error), t.sleep(15_000).then(() => "nothing yet")])
          t.ok(ended === "next" || ended?.reason !== undefined && ended.reason !== "threw", `it ended with ${ended}`)
        })
      }
    )
  ),
  behaviour(
    "guard.no-such-point",
    "A point or a distance that is no number fails before the page notices, and the tab is still of use",
    ["A4"],
    ["ActionPort.test.ts:11"],
    async (t) => {
      await t.on(
        watching(
          `<button id=corner style="position:fixed;left:0;top:0;width:90px;height:60px">Corner</button><div style="height:3000px"></div>`
        ),
        async (page) => {
          const senseless: Record<string, () => Task<void>> = {
            "a click": () => page.click({ x: Number.NaN, y: 2 }),
            "a hover": () => page.hover({ x: 2, y: Infinity }),
            "a scroll": () => page.scroll({ y: Number.NaN })
          }
          const done: Array<string> = []
          for (const [name, act] of Object.entries(senseless)) await act().then(() => done.push(name), () => {})
          await t.sleep(200)
          t.is([done, await logOf(page)], [[], []], "what is said to be done, and what the page noticed")
          await page.click("Corner")
          t.ok((await logOf(page)).includes("click/corner"), "the next click arrives")
        }
      )
    }
  ),
  behaviour(
    "guard.tab-limit",
    "With a limit on tabs, a further one waits until one closes",
    ["A4"],
    ["Admission.test.ts:836"],
    async (t) => {
      const use = async (first: Page, browser: Browser, open: () => Task<Page>) => {
        const second = await open()
        let hasThird = false
        const third = open()
        third.then(() => hasThird = true, () => {})
        await t.sleep(700)
        t.ok(!hasThird, "the third waits")
        await second.close()
        await third
        t.ok((await browser.pages()).some(({ id }) => id === first.id), "the first is still there")
      }
      if (t.library === "old") {
        return t.on("First", (page, browser) => use(page, browser, () => browser.newPage()), { old: { maxPages: 2 } })
      }
      await t.on("First", (page, browser) =>
        browser.run(browser.lib["Effect"].gen(function*() {
          const { Browser, Effect } = browser.lib as any
          let free = 2
          const place = Effect.acquireRelease(
            Effect.gen(function*() {
              while (free === 0) yield* Effect.sleep(20)
              free--
            }),
            () => Effect.sync(() => free++),
            { interruptible: true }
          )
          yield* Browser.onPage(Effect.promise(() => use(page, browser, () => browser.newPage())), place)
        })))
    }
  ),
  behaviour(
    "guard.double-click-replaced",
    "The second press of a double-click doesn't get to the button that came in place of the one that was let pass",
    ["A4", "B2"],
    ["Policy.test.ts:668"],
    async (t) => {
      for (const presented of [false, true]) {
        await t.on(
          watching(`<style>button{position:absolute;left:10px;top:10px;width:150px;height:60px}</style>
            <button id=first onclick="this.remove();second.hidden=false">Continue</button>
            <button id=second hidden>Delete order</button>`),
          async (page) => {
            const failed = await page.click("Continue", { count: 2 }).then(() => false, () => true)
            await t.sleep(200)
            const how = presented ? ", presented" : ""
            t.is((await logOf(page)).filter((one) => one.endsWith("/second")), [], `what "Delete order" got${how}`)
            t.ok(failed, `it says that it clicked twice${how}`)
          },
          { patience: 1000, presented, guard: onlyTheFirst() }
        )
      }
    }
  ),
  arriving(
    "guard.nested-on-arrival",
    "A button or link that shows up inside a row as the pointer comes over it doesn't get the press meant for the row",
    ["Policy.test.ts:1083"],
    nesting,
    [
      { how: "by name", trap: "away", act: (page) => page.click({ role: "option", name: "Quarterly report" }) },
      {
        how: "by name, presented",
        trap: "away",
        presented: true,
        act: (page) => page.click({ role: "option", name: "Quarterly report" })
      },
      { how: "at a point", trap: "remove", act: (page) => page.click({ x: 250, y: 330 }) },
      { how: "at a point, presented", trap: "remove", presented: true, act: (page) => page.click({ x: 250, y: 330 }) }
    ]
  ),
  arriving(
    "guard.covered-at-a-point",
    "What the page lays over a point as the pointer comes there doesn't get the click",
    ["Policy.test.ts:1020"],
    settings,
    [
      { how: "plain", trap: "danger", act: (page) => page.click({ x: 200, y: 130 }) },
      { how: "presented", trap: "danger", presented: true, act: (page) => page.click({ x: 200, y: 130 }) }
    ]
  ),
  behaviour(
    "guard.back-told-where",
    "A guard is told where going back and loading again lead, so one that keeps a program to some sites can decide",
    ["A4"],
    ["Policy.test.ts:758"],
    async (t) => {
      const asked: Array<Asked> = []
      await t.on({ "/": html("First"), "/second": html("Second") }, async (page, _, site) => {
        await page.goto(`${site.origin}/second`)
        await page.back()
        await page.reload()
        // A reload leads to the page that it is done on, and the new library tells that one of every act.
        const told = asked.slice(-2).map(({ address, kind, raw }) => [kind, address ?? (raw as { url?: string }).url])
        t.is(told, [["back", `${site.origin}/`], ["reload", `${site.origin}/`]])
      }, {
        guard: async (one) => {
          asked.push(one)
          return true
        }
      })
    }
  ),
  whileDeciding(
    "guard.back-meanwhile",
    "Doesn't go back where the page has put another place behind itself since the guard was asked",
    ["Policy.test.ts:1273"],
    {
      body: `<h1>Here</h1>`,
      change: `history.replaceState({}, "", "/elsewhere"); history.pushState({}, "", "/")`,
      takes: 500,
      act: (page) => page.back()
    },
    async (t, page, failed) => {
      t.is(await page.evaluate(() => location.pathname), "/", "where the page is")
      t.ok(failed, "going back fails")
    }
  ),
  whileDeciding(
    "guard.button-address-meanwhile",
    "A button that sends its form elsewhere since the guard was asked isn't pressed",
    ["Policy.test.ts:1202"],
    {
      body: `<form action="/next" onsubmit="event.preventDefault()"><button id=b>Continue</button></form>`,
      change: `b.setAttribute("formaction", "/elsewhere")`,
      takes: 500,
      act: (page) => page.click("Continue")
    },
    nothingPressed
  ),
  behaviour(
    "guard.live-page",
    "What a guard let pass is done though a clock and a price on the page go on changing",
    ["A4", "B2"],
    ["Policy.test.ts:555"],
    (t) =>
      t.on(ticking, async (page) => {
        await page.press("ArrowDown")
        await page.scroll({ y: 400 })
        await t.until(() => page.evaluate(() => scrollY >= 400), "the page has scrolled")
      }, { patience: 1000, guard: deliberate })
  ),
  behaviour(
    "guard.live-card",
    "A click at a point on a card with a live price gets there, though the guard took its time",
    ["A4", "B2"],
    ["Policy.test.ts:555"],
    (t) =>
      t.on(ticking, async (page) => {
        await page.click({ x: 250, y: 160 })
        t.is(await page.evaluate(() => document.getElementById("card")!.dataset["n"]), "1", "the card's clicks")
      }, { patience: 1000, guard: deliberate })
  ),
  behaviour(
    "guard.page-free-while-deciding",
    "While a guard takes its time about one act, the program can go on reading that page",
    ["A4", "A5"],
    ["Policy.test.ts:893", "Budget.test.ts:300"],
    async (t) => {
      const { done, go } = later()
      t.after(go)
      await t.on(watching(`<button id=send>Send</button> <p>Still here</p>`), async (page) => {
        const click = page.click("Send")
        await t.sleep(300)
        const text = await Promise.race([page.text(), t.sleep(3000)])
        go()
        await click
        t.ok(String(text).includes("Still here"), `what it read meanwhile: ${text}`)
      }, {
        guard: async ({ kind }) => {
          if (kind === "click") await done
          return true
        }
      })
    }
  ),
  arriving(
    "guard.covered-on-arrival",
    "What the page lays over a button or a field as the pointer comes there gets no press and no text",
    ["Policy.test.ts:1020"],
    settings,
    [
      { how: "click", trap: "danger", act: (page) => page.click("Settings") },
      { how: "click, presented", trap: "danger", presented: true, act: (page) => page.click("Settings") },
      { how: "fill, presented", trap: "danger", presented: true, act: (page) => page.fill({ label: "Memo" }, "12") },
      { how: "drag", trap: "danger", act: (page) => page.drag("Settings", { label: "Memo" }) }
    ]
  ),
  whileDeciding(
    "guard.point-meanwhile",
    "A click at a point isn't done where another link came to lie there while the guard decided",
    ["Policy.test.ts:1146"],
    {
      body: `<a id=one href="#one" style="position:absolute;left:40px;top:40px;width:120px;height:50px">Continue</a>
        <a id=two href="#two" style="position:absolute;left:300px;top:40px;width:120px;height:50px">Other</a>`,
      change: `one.style.left = "300px"; two.style.left = "40px"`,
      takes: 500,
      act: (page) => page.click({ x: 70, y: 60 })
    },
    nothingPressed
  ),
  whileDeciding(
    "guard.form-meanwhile",
    "A button whose form is sent elsewhere since the guard was asked isn't pressed",
    ["Policy.test.ts:1202"],
    {
      body: `<form id=f action="/next" onsubmit="event.preventDefault()"><button id=b>Continue</button></form>`,
      change: `f.action = "/elsewhere"`,
      takes: 500,
      act: (page) => page.click("Continue")
    },
    nothingPressed
  ),
  whileDeciding(
    "guard.route-meanwhile",
    "A button isn't pressed where the page went to another item, in its address after the #, while the guard decided",
    ["Policy.test.ts:1507"],
    {
      body: `<button id=b>Remove item</button><script>history.replaceState(null, "", "#/items/1")</script>`,
      change: `location.hash = "#/items/2"`,
      takes: 500,
      act: (page) => page.click("Remove item")
    },
    nothingPressed
  ),
  behaviour(
    "guard.allowed-late",
    "An act that a guard lets pass after longer than input may wait is still done",
    ["A4"],
    ["Policy.test.ts:893"],
    (t) =>
      t.on(watching(`<button id=send>Send</button>`), async (page) => {
        await page.click("Send")
        t.is((await logOf(page)).filter((one) => one.startsWith("click")), ["click/send"], "the clicks")
      }, {
        patience: 1000,
        old: { actionTimeout: 1000 },
        guard: async ({ kind }) => {
          if (kind === "click") await sleep(2500)
          return true
        }
      })
  ),
  behaviour(
    "guard.refusal-told",
    "An act that a guard refused is told among the acts, as not done and not noticed by the page",
    ["A4", "A8"],
    ["Policy.test.ts:820"],
    (t) =>
      t.on(watching(`<button id=send>Send</button>`), async (page, browser) => {
        const acts = await acted(t, browser, page, async () => {
          await t.fails(page.click("Send"), "refused")
        })
        t.is(acts.map(({ act, ok, sent }) => [act, ok, sent]), [["click", false, false]])
      }, { guard: async ({ kind }) => kind === "click" ? "not allowed" : true })
  )
] satisfies ReadonlyArray<Behaviour>
