/** Clicks, keys, fields and drags, on pages as awkward as real ones. */
import type { Browser, Page } from "../driver.ts"
import { behaviour, html, left, type Site, type Test } from "../harness.ts"

interface Seen {
  readonly type: string
  readonly key: string
  readonly code: string
  readonly on: string
  readonly trusted: boolean
  readonly x: number
  readonly y: number
  readonly dy: number
  readonly shift: boolean
  readonly control: boolean
  readonly at: number
}
/** Goes into a page to note every input it gets, before its own handlers do. Chrome sends a new page a move to 0,0 by itself. */
export const noting =
  `<script>window.seen=[];for(const type of ["mousemove","mousedown","mouseup","click","dblclick","contextmenu","auxclick","wheel","keydown","keyup","submit"])
  document.addEventListener(type,(e)=>type==="mousemove"&&!e.clientX&&!e.clientY||seen.push({type,key:e.key??"",code:e.code??"",on:e.target.id??"",trusted:e.isTrusted,x:e.clientX??0,y:e.clientY??0,dy:e.deltaY??0,shift:!!e.shiftKey,control:!!e.ctrlKey,at:performance.now()}),{capture:true,passive:true})</script>`
export const seen = async (page: Page, ...types: ReadonlyArray<string>): Promise<ReadonlyArray<Seen>> => {
  const all = await page.evaluate(() => (window as any).seen as ReadonlyArray<Seen>)
  return types.length === 0 ? all : all.filter(({ type }) => types.includes(type))
}
export const valueOf = (page: Page, id: string) =>
  page.evaluate((id: string) => (document.getElementById(id) as HTMLInputElement).value, id)
export const focus = (page: Page, id: string) =>
  page.evaluate((id: string) => {
    document.getElementById(id)!.focus()
  }, id)
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

/** The same, and it also tells the server at once. A program can't ask a page about an act that is still under way. */
export const telling = `${noting}<script>for(const type of ["mousemove","mousedown","mouseup","keydown"])
  document.addEventListener(type,(e)=>{if(type==="mousemove"&&!e.clientX&&!e.clientY)return;window.told??={};if(!told[type]){told[type]=1;fetch("/told-"+type)}},{capture:true,passive:true})</script>`
/** Waits until the page has noticed such an input. */
export const told = (t: Test, site: Site, type: string) =>
  t.until(() => site.seen.includes(`GET /told-${type}`), `the page's first ${type}`)

/** Every key that went down came up again, and none went down twice on the way. */
const balanced = (keys: ReadonlyArray<Seen>): string | undefined => {
  const held = new Set<string>()
  for (const { code, key, type } of keys) {
    if (type === "keydown") {
      if (held.has(code)) return `${key} went down twice`
      held.add(code)
    } else if (!held.delete(code)) return `${key} came up without going down`
  }
  return held.size === 0 ? undefined : `${[...held].join(", ")} stayed down`
}

/** What a program is told of the acts done: each with what it was done to, and whether it worked. */
export const acted = async (t: Test, browser: Browser, page: Page, program: () => Promise<void>) => {
  if (t.library === "old") {
    await program()
    const events: ReadonlyArray<any> = await browser.run(page.raw.recentEvents)
    return events.filter(({ _tag, name }) => _tag === "Action" && name !== "navigate").map((event) => ({
      act: event.name as string,
      role: event.subject?.role ?? "",
      name: event.subject?.name ?? "",
      text: event.text as string | undefined,
      ok: event.ok as boolean,
      sent: event.dispatched as boolean
    }))
  }
  const { Act, Effect, Page: P, Redacted, Stream } = browser.lib as any
  const events: Array<any> = []
  const reading = browser.run(
    Stream.runForEach(P.events, (event: any) => Effect.sync(() => events.push(event))),
    page
  )
  await t.sleep(50)
  await program()
  await t.sleep(100)
  await reading.cancel()
  return events.filter(({ _tag }) => _tag === "Acted").map(({ act, error, reachedPage }) => ({
    act: { fill: "type" }[act._tag.toLowerCase() as string] ?? act._tag.toLowerCase() as string,
    role: act.element?.role ?? "",
    name: act.element?.name ?? "",
    text: act.text === undefined
      ? undefined
      : `${Redacted.isRedacted(act.text) ? act.text : act.text} ${Act.format(act)}`,
    ok: error === undefined,
    sent: reachedPage as boolean
  }))
}

const order = html(`${noting}<main><h1>Place an order</h1>
  <label>Amount <input id="amount" value="10"></label>
  <label>Coin <select id="coin"><option value="btc">Bitcoin</option><option value="eth">Ethereum</option></select></label>
  <label><input type="checkbox" id="agree"> I agree</label>
  <button id="submit" onclick="outcome.textContent='Ordered '+amount.value+' '+coin.value+(agree.checked?' (agreed)':'')">Submit</button>
  <p id="outcome">Not ordered</p>
  <input type="range" id="slider" min="0" max="100" value="0" aria-label="Level" style="display:block;width:400px;margin:0">
  <output id="level">0</output><script>slider.oninput=()=>level.textContent=slider.value</script></main>`)
const outcome = (page: Page) => page.evaluate(() => document.getElementById("outcome")!.textContent)

const armed = html(
  `<button autofocus onclick="document.title='Deleted'">Delete account</button>${noting}`,
  "Armed"
)

/** A search field whose page puts another in its place once it is pressed, as typeahead widgets do. */
const typeahead = (
  { focused, name = "Search", type = "search", when = "queueMicrotask" }: {
    focused: boolean
    name?: string
    type?: string
    when?: "queueMicrotask" | "setTimeout"
  }
) =>
  html(`<div id="holder"><input id="first" type="${type}" aria-label="Search" style="width:300px;height:30px"></div>
  <script>first.addEventListener("focus",()=>${when}(()=>{const next=document.createElement("input");
    next.id="second";next.type="${
    type === "password" ? "text" : type
  }";next.setAttribute("aria-label","${name}");next.style.cssText="width:300px;height:30px";
    holder.replaceChildren(next);${focused ? "next.focus()" : ""}}),{once:true})</script>`)

export default [
  // Fields and forms

  behaviour(
    "input.form",
    "Fills a field, chooses from a list, ticks a box and presses a button, each found by its name",
    ["B1"],
    ["Page.test.ts:241"],
    (t) =>
      t.on(order, async (page) => {
        await page.fill({ label: "Amount" }, "25")
        await page.select({ label: "Coin" }, "Ethereum")
        await page.click({ role: "checkbox", name: "I agree" })
        await page.click({ role: "button", name: "Submit" })
        t.is(await outcome(page), "Ordered 25 eth (agreed)")
      })
  ),
  behaviour(
    "input.told-what-was-acted-on",
    "Tells of each act what kind of element it was done to and what that was called, which outlives the page",
    ["B1", "A8"],
    ["Page.test.ts:241", "Page.test.ts:469"],
    (t) =>
      t.on(order, async (page, browser) => {
        const box = (await page.find({ role: "slider", name: "Level" }))[0]!.box
        const acts = await acted(t, browser, page, async () => {
          await page.fill({ label: "Amount" }, "25")
          await page.select({ label: "Coin" }, "Ethereum")
          await page.click({ role: "checkbox", name: "I agree" })
          await page.click({ role: "button", name: "Submit" })
          await page.drag({ x: box.x + 2, y: box.y + box.height / 2 }, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2
          })
        })
        t.is(acts.map(({ act, name, ok, role }) => [act, role, name, ok]), [
          ["type", "textbox", "Amount", true],
          ["select", "combobox", "Coin", true],
          ["click", "checkbox", "I agree", true],
          ["click", "button", "Submit", true],
          ["drag", "slider", "Level", true]
        ])
      })
  ),
  behaviour(
    "input.slider",
    "Drags a slider from one point to another",
    ["B1"],
    ["Page.test.ts:469"],
    (t) =>
      t.on(order, async (page) => {
        const box = (await page.find({ role: "slider", name: "Level" }))[0]!.box
        const y = box.y + box.height / 2
        await page.drag({ x: box.x + 2, y }, { x: box.x + box.width / 2, y })
        const level = Number(await page.evaluate(() => document.getElementById("level")!.textContent))
        t.ok(level > 35 && level < 65, `the slider is in the middle, not at ${level}`)
      })
  ),
  behaviour(
    "input.replaced-field",
    "Types into the field that a page puts in place of the pressed one, where it has the same name and the cursor",
    ["B1", "F5"],
    ["Presentation.test.ts:536"],
    async (t) => {
      for (const when of ["queueMicrotask", "setTimeout"] as const) {
        for (const presented of [false, true]) {
          await t.on(typeahead({ focused: true, when }), async (page) => {
            await page.fill({ role: "searchbox", name: "Search" }, "proof of work")
            t.is(await valueOf(page, "second"), "proof of work", `${presented ? "presented" : "plain"}, ${when}`)
          }, { presented })
        }
      }
    }
  ),
  behaviour(
    "input.replaced-by-another-field",
    "Never types into a field of another name that a page puts in place of the pressed one",
    ["B1", "F5"],
    ["Presentation.test.ts:536"],
    (t) =>
      t.on(typeahead({ focused: true, name: "Find" }), async (page) => {
        await page.fill({ role: "searchbox", name: "Search" }, "proof of work").catch(() => {})
        t.is(await valueOf(page, "second"), "")
      }, { presented: true, patience: 1000 })
  ),
  behaviour(
    "input.replaced-secret-field",
    "Never types a password into the plain field that a page puts in place of the password field",
    ["B1", "F5"],
    ["Presentation.test.ts:536"],
    (t) =>
      t.on(typeahead({ focused: true, type: "password" }), async (page) => {
        await page.fill({ label: "Search" }, "hunter2", { secret: true }).catch(() => {})
        t.is(await valueOf(page, "second"), "")
      }, { presented: true, patience: 1000 })
  ),
  behaviour(
    "input.replaced-by-another-field-unseen",
    "Nor does it where nobody watches",
    ["B1"],
    ["Presentation.test.ts:536", "Page.test.ts:351"],
    (t) =>
      t.on(typeahead({ focused: true, name: "Find" }), async (page) => {
        await page.fill({ role: "searchbox", name: "Search" }, "proof of work").catch(() => {})
        t.is(await valueOf(page, "second"), "")
      }, { patience: 1000 })
  ),
  behaviour(
    "input.replaced-secret-field-unseen",
    "Nor does it type the password there where nobody watches",
    ["B1"],
    ["Presentation.test.ts:536", "Page.test.ts:351"],
    (t) =>
      t.on(typeahead({ focused: true, type: "password" }), async (page) => {
        await page.fill({ label: "Search" }, "hunter2", { secret: true }).catch(() => {})
        t.is(await valueOf(page, "second"), "")
      }, { patience: 1000 })
  ),

  // Typing

  behaviour(
    "input.type-would-press",
    "Refuses to type where a letter or a space would press the button or tick the box that has the cursor",
    ["B1"],
    ["Page.test.ts:351"],
    (t) =>
      t.on(order, async (page) => {
        await focus(page, "submit")
        const first = await t.fails(page.type("a b"))
        t.is(first.sent, false, "whether the page may have noticed")
        await t.fails(page.fill({ role: "button", name: "Submit" }, "ok go"))
        await focus(page, "agree")
        await t.fails(page.type(" "))
        t.is(await outcome(page), "Not ordered")
        t.is(await page.evaluate(() => (document.getElementById("agree") as HTMLInputElement).checked), false)
      }, { patience: 1000 })
  ),
  behaviour(
    "input.keys-without-a-field",
    "Types to a page where nothing has the cursor, such as a game played by keys",
    ["B1"],
    ["Page.test.ts:351"],
    (t) =>
      t.on(html(`${noting}<h1>Game</h1>`), async (page) => {
        await blur(page)
        await page.type("wasd")
        t.is((await seen(page, "keydown")).map(({ key }) => key).join(""), "wasd")
      })
  ),
  behaviour(
    "input.type-real-keys",
    "Types letters with real keys, which go down and come up in order and are trusted by the page",
    ["B1", "B3"],
    ["Input.test.ts:14", "Input.test.ts:299"],
    async (t) => {
      for (const presented of [false, true]) {
        const text = "Az09!? letter and cool"
        await t.on(html(`${noting}<input id="note" aria-label="Note" autofocus>`), async (page) => {
          await focus(page, "note")
          await page.type(text)
          const keys = await seen(page, "keydown", "keyup")
          const downs = keys.filter(({ key, type }) => type === "keydown" && key !== "Shift")
          t.is(await valueOf(page, "note"), text)
          t.is(downs.map(({ key }) => key).join(""), text, presented ? "keys, presented" : "keys")
          t.is(balanced(keys), undefined, "keys that stay down")
          t.ok(keys.every(({ trusted }) => trusted), "every key is trusted")
        }, { presented })
      }
    }
  ),
  behaviour(
    "input.field-that-listens",
    "Types into a field whose page follows the keys, such as one that offers matches or formats a number as they come",
    ["B1"],
    ["Input.test.ts:14", "Input.test.ts:299"],
    (t) =>
      t.on(
        html(
          `<input id="city" aria-label="City" onkeyup="offers.textContent=['Oslo','Bergen','Bodø'].filter((x)=>x.startsWith(this.value)).join()"><p id="offers"></p>`
        ),
        async (page) => {
          const matches = () => page.evaluate(() => document.getElementById("offers")!.textContent)
          await focus(page, "city")
          await page.type("Be")
          t.is(await matches(), "Bergen", "what the page offers after typing")
          await page.fill({ label: "City" }, "Os")
          t.is(await matches(), "Oslo", "what the page offers after filling")
        }
      )
  ),
  behaviour(
    "input.code-in-boxes",
    "Types a code into a row of boxes for one digit each, where the page moves the cursor on after each",
    ["B1", "B3"],
    ["Input.test.ts:14", "Input.test.ts:299"],
    async (t) => {
      for (const presented of [false, true]) {
        await t.on(
          html(
            [0, 1, 2, 3].map((i) =>
              `<input id="d${i}" aria-label="Digit ${
                i + 1
              }" maxlength="1" size="1" oninput="this.nextElementSibling?.focus()">`
            ).join("")
          ),
          async (page) => {
            await focus(page, "d0")
            await page.type("1234")
            const digits = await page.evaluate(() =>
              [...document.querySelectorAll("input")].map((one) => one.value).join("|")
            )
            t.is(digits, "1|2|3|4", presented ? "the boxes, presented" : "the boxes")
          },
          { presented }
        )
      }
    }
  ),
  behaviour(
    "input.field-that-filters",
    "Leaves out of a field the letters that the page doesn't let a person type there",
    ["B1"],
    ["Input.test.ts:14", "Input.test.ts:299"],
    (t) =>
      t.on(
        html(
          `<input id="n" aria-label="Number" onkeydown="if(event.key.length===1&&!/[0-9]/.test(event.key))event.preventDefault()">`
        ),
        async (page) => {
          await focus(page, "n")
          await page.type("12ab34")
          t.is(await valueOf(page, "n"), "1234")
        }
      )
  ),
  behaviour(
    "input.type-any-text",
    "Types what no key makes, such as accents, emoji and Chinese, whole and in its place",
    ["B1", "B3"],
    ["Input.test.ts:299", "Presentation.test.ts:96"],
    async (t) => {
      for (const presented of [false, true]) {
        await t.on(html(`<textarea id="note" aria-label="Note"></textarea>`), async (page) => {
          const text = "aé👩‍💻 b終c"
          await focus(page, "note")
          await page.type(text)
          t.is(await valueOf(page, "note"), text, presented ? "typed, presented" : "typed")
          await page.fill({ label: "Note" }, `${text}!`)
          t.is(await valueOf(page, "note"), `${text}!`, presented ? "filled, presented" : "filled")
        }, { presented })
      }
    }
  ),
  behaviour(
    "input.newline-does-not-send",
    "Types a line break into a message without sending it, where the page sends on Enter",
    ["B1"],
    ["Input.test.ts:299"],
    (t) =>
      t.on(
        html(
          `<form onsubmit="sent.textContent=+sent.textContent+1;return false"><textarea id="note" aria-label="Message"
          onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();this.form.requestSubmit()}"></textarea></form><p id="sent">0</p>`
        ),
        async (page) => {
          const sent = () => page.evaluate(() => document.getElementById("sent")!.textContent)
          await focus(page, "note")
          await page.type("one\ntwo")
          t.is([await valueOf(page, "note"), await sent()], ["one\ntwo", "0"], "typed, and how often it was sent")
          await page.fill({ label: "Message" }, "three\nfour")
          t.is([await valueOf(page, "note"), await sent()], ["three\nfour", "0"], "filled, and how often it was sent")
        }
      )
  ),
  behaviour(
    "input.long-text",
    "Puts a text of thousands of letters into a field whole, in a few seconds, also under a guard",
    ["B1"],
    ["Latency.latency.ts:100"],
    (t) =>
      t.on(html(`<textarea id="note" aria-label="Note"></textarea>`), async (page) => {
        const text = "All work and no play. ".repeat(200)
        const began = Date.now()
        await page.fill({ label: "Note" }, text)
        t.is((await valueOf(page, "note")) === text, true, "whether the whole text is there")
        t.ok(Date.now() - began < 10_000, `it took ${Date.now() - began} ms`)
      }, { guard: async () => true })
  ),
  behaviour(
    "input.typing-ends-with-the-page",
    "Stops typing when the page goes to another one in the middle of a text, and presses nothing there",
    ["B1", "B3"],
    ["Rhythm.test.ts:295"],
    async (t) => {
      for (const presented of [false, true]) {
        await t.on({
          "/": html(
            `<input id="note" aria-label="Note" oninput="if(this.value.length>1&&!window.gone){window.gone=1;location.href='/armed'}">`
          ),
          "/armed": armed
        }, async (page) => {
          await focus(page, "note")
          const failed = await page.type("hello there my friend").then(() => undefined, (error) => error)
          await t.until(async () => (await page.title().catch(() => "")) !== "Test", "the next page")
          await t.sleep(300)
          t.is(await page.title(), "Armed", presented ? "the next page's title, presented" : "the next page's title")
          t.is((await seen(page, "keydown")).length, 0, "keys that got to the next page")
          if (presented) t.ok(failed !== undefined, "it says that it typed the whole text")
        }, { presented })
      }
    }
  ),
  behaviour(
    "input.keys-stop-at-the-next-page",
    "Asked for a key several times, stops once the first has led to another page",
    ["B1"],
    ["Page.test.ts:440"],
    (t) =>
      t.on({ "/": html(`<a id="next" href="/armed">Next</a>`), "/armed": armed }, async (page, browser) => {
        await focus(page, "next")
        const twice = t.library === "old"
          ? browser.run(page.raw.press("Enter", { times: 2, holdMillis: 600 }))
          : browser.run(
            (browser.lib["Page"] as any).press("Enter").pipe(
              (browser.lib["Effect"] as any).repeat({ times: 1 })
            ),
            page
          )
        await twice.catch(() => {})
        await t.until(async () => (await page.title().catch(() => "")) !== "Test", "the next page")
        await t.sleep(300)
        t.is(await page.title(), "Armed", "the next page's title")
      })
  ),
  behaviour(
    "input.press-on-an-element",
    "Presses a key on an element it names, which gets the cursor first without being clicked",
    ["B1"],
    ["Page.test.ts:214", "Input.regressions.test.ts:17"],
    (t) =>
      t.on(order, async (page, browser) => {
        if (t.library === "old") {
          const [submit] = await page.find({ role: "button", name: "Submit" })
          await browser.run(page.raw.press("Enter", { on: submit!.handle }))
        } else {
          // Its `press` goes where the cursor is, so a program puts it there with a script.
          await focus(page, "submit")
          await page.press("Enter")
        }
        t.is(await outcome(page), "Ordered 10 btc")
        t.is((await seen(page, "mousedown")).length, 0, "presses of the pointer")
      })
  ),
  behaviour(
    "input.keys-of-a-live-page",
    "Presses keys on a page whose text changes all the time",
    ["B1", "B3"],
    ["Rhythm.test.ts:278"],
    async (t) => {
      for (const presented of [false, true]) {
        await t.on(
          html(`${noting}<p>Live <span id="clock">0</span></p><script>let tick=0;const channel=new MessageChannel();
            channel.port1.onmessage=()=>{clock.textContent=String(++tick);channel.port2.postMessage(0)};channel.port2.postMessage(0)</script>`),
          async (page) => {
            for (let i = 0; i < 3; i++) await page.press("ArrowDown")
            t.is((await seen(page, "keydown")).length, 3, "keys")
          },
          { presented }
        )
      }
    }
  ),

  // Secrets

  behaviour(
    "input.secret-field-only",
    "Refuses to type what the program calls a secret into a field that shows it to anyone",
    ["B1"],
    ["Page.test.ts:399"],
    (t) =>
      t.on(
        html(
          `<label>Company <input id="company"></label><label>Password <input id="password" type="password"></label>`
        ),
        async (page) => {
          await focus(page, "company")
          await t.fails(page.type("hunter2", { secret: true }))
          t.is(await valueOf(page, "company"), "")
          await focus(page, "password")
          await page.type("hunter2", { secret: true })
          t.is(await valueOf(page, "password"), "hunter2")
        }
      )
  ),
  behaviour(
    "input.secret-not-told",
    "Tells of a typed password that something was typed into that field, and never what",
    ["B1", "A8"],
    ["Page.test.ts:399", "Page.test.ts:300"],
    (t) =>
      t.on(html(`<label>Password <input id="password" type="password"></label>`), async (page, browser) => {
        const acts = await acted(t, browser, page, async () => {
          await focus(page, "password")
          await page.type("hunter2", { secret: true })
          await page.fill({ label: "Password" }, "swordfish")
        })
        t.is(acts.map(({ act, name, ok }) => [act, name, ok]), [["type", "Password", true], ["type", "Password", true]])
        t.ok(!/hunter2|swordfish/.test(JSON.stringify(acts)), "the password shows in what is told")
        t.is(await valueOf(page, "password"), "swordfish")
      })
  ),

  // Points, frames and old elements

  behaviour(
    "input.canvas",
    "Plays what is drawn on a canvas by points of the page",
    ["B1"],
    ["Page.test.ts:694"],
    (t) =>
      t.on(
        html(
          `<canvas id="game" width="600" height="400"></canvas><script>game.onclick=(e)=>document.title=e.offsetX+","+e.offsetY</script>`
        ),
        async (page) => {
          await page.click({ x: 300, y: 320 })
          t.is(await page.title(), "300,320")
        }
      )
  ),
  behaviour(
    "input.point-outside",
    "Refuses a point outside of what the tab shows, and says so, rather than click nothing",
    ["B1"],
    ["Page.test.ts:694"],
    (t) =>
      t.on(order, async (page) => {
        const failure = await t.fails(page.click({ x: 5000, y: 5 }))
        t.is(failure.sent, false, "whether the page may have noticed")
      }, { patience: 500 })
  ),
  behaviour(
    "input.ends-outside",
    "Refuses to hover, scroll over or drag to a point outside of what the tab shows, before the page notices anything",
    ["B1"],
    ["Page.test.ts:694"],
    (t) =>
      t.on(html(`${noting}<div style="height:3000px">Tall</div>`), async (page) => {
        await t.fails(page.hover({ x: 5000, y: 5 }))
        await t.fails(page.scroll({ y: 100, over: { x: 5000, y: 5000 } }))
        await t.fails(page.drag({ x: 10, y: 10 }, { x: 10, y: 5000 }))
        t.is((await seen(page)).length, 0, "what the page noticed")
      }, { patience: 500 })
  ),
  behaviour(
    "input.numbers-that-make-no-sense",
    "Refuses to scroll by, or click, a number of times that is no finite number, before the page notices anything",
    ["B1"],
    ["Track.test.ts:406"],
    async (t) => {
      const page = html(`${noting}<div style="height:3000px"><button id="b">Press</button></div>`)
      await t.on(page, async (page) => {
        for (
          const wrong of [
            () => page.scroll({ y: Infinity }),
            () => page.scroll({ x: NaN }),
            () => page.click("Press", { count: NaN })
          ]
        ) {
          const failure = await t.fails(wrong())
          t.is(failure.sent, false, "whether the page may have noticed")
        }
        t.is((await seen(page, "mousedown", "wheel")).length, 0, "what the page noticed")
        await page.click("Press")
        t.is((await seen(page, "click")).length, 1, "clicks afterwards")
      }, { patience: 500 })
    },
    { limit: 25_000 }
  ),
  behaviour(
    "input.scaled-frame",
    "Clicks the right place in a frame that the page shows enlarged",
    ["B1"],
    ["Page.test.ts:1084"],
    (t) =>
      t.on(
        html(
          `<iframe title="Scaled view" style="position:absolute;left:50px;top:50px;width:250px;height:130px;border:0;transform:scale(2);transform-origin:top left" srcdoc="<body style=margin:0><button style=position:absolute;left:100px;top:20px;width:100px;height:60px onclick=&quot;parent.document.title=event.clientX+','+event.clientY&quot;>Scaled action</button>"></iframe>`
        ),
        async (page) => {
          await page.click({ x: 350, y: 130 })
          t.is(await page.title(), "150,40", "where the frame got the click")
        }
      )
  ),
  behaviour(
    "input.old-element",
    "Refuses an element of a page that has gone since, and clicks nothing on the new one",
    ["B1", "C1"],
    ["Page.test.ts:504", "Page.test.ts:540"],
    (t) =>
      t.on({
        "/": order,
        "/next": html(`${noting}<button id="other" style="width:100%;height:300px">Submit</button>`)
      }, async (page, _, site) => {
        const [submit] = await page.find({ role: "button", name: "Submit" })
        await page.goto(`${site.origin}/next`)
        const failure = await t.fails(page.click(submit!), "stale", "not found")
        t.is(failure.sent, false, "whether the page may have noticed")
        t.is((await seen(page)).length, 0, "what the new page noticed")
      }, { patience: 500 })
  ),
  behaviour(
    "input.old-element-in-a-frame",
    "Refuses an element of a frame that has gone to another page since",
    ["B1", "C1"],
    ["Page.test.ts:504"],
    (t) =>
      t.on({
        "/": html(`<iframe id="child" src="/one"></iframe>`),
        "/one": html(`<button onclick="parent.document.title='pressed'">Frame action</button>`),
        "/two": html(`<button onclick="parent.document.title='wrong'">Frame action</button>`)
      }, async (page) => {
        const [framed] = await t.until(async () => {
          const found = await page.find({ role: "button", name: "Frame action" })
          return found.length > 0 ? found : undefined
        }, "the frame's button") as any
        await page.evaluate(() => {
          ;(document.getElementById("child") as HTMLIFrameElement).contentWindow!.location.href = "/two"
        })
        await t.until(
          () =>
            page.evaluate(() =>
              (document.getElementById("child") as HTMLIFrameElement).contentDocument?.URL.endsWith("/two") === true &&
              (document.getElementById("child") as HTMLIFrameElement).contentDocument!.readyState === "complete"
            ),
          "the frame's next page"
        )
        await t.fails(page.click(framed), "stale", "not found")
        t.is(await page.title(), "Test")
      }, { patience: 500 })
  ),

  // What a click leads to

  behaviour(
    "input.click-then-read",
    "After a click that leads to another page, what the program reads next is of that page",
    ["A5", "B1"],
    ["Page.test.ts:1116"],
    (t) =>
      t.on({
        "/": html(
          `<h1>Start</h1><a href="/next">Link</a><button onclick="setTimeout(()=>location.href='/next',0)">Timer</button>
          <a href="/late">Later</a>`
        ),
        "/next": html(`<h1>The next page</h1>`),
        "/late": async (_, response) => {
          await t.sleep(300)
          response.writeHead(200, { "content-type": "text/html" }).end(html(`<h1>The next page</h1>`))
        }
      }, async (page, _, site) => {
        for (const name of ["Link", "Timer", "Later"]) {
          await page.goto(`${site.origin}/`)
          await page.click(name)
          const text = await page.text()
          t.ok(text.includes("The next page"), `after ${name} it read ${JSON.stringify(text)}`)
        }
      })
  ),
  behaviour(
    "input.click-leads-nowhere",
    "Doesn't wait after a click that asks for no other page: one that fetches, changes the address, or gets no content",
    ["A5", "B1"],
    ["Page.test.ts:1116", "Latency.latency.ts:51", "Latency.latency.ts:65"],
    async (t) => {
      const site = await t.site({
        "/": html(
          `<h1 id="h">Still</h1><button onclick="fetch('/slow').then((r)=>r.text()).then((x)=>h.textContent=x)">Fetch</button>
          <button onclick="history.pushState({},'','/pushed')">Push</button><a href="/empty">Empty</a>`
        ),
        "/slow": async (_, response) => {
          await t.sleep(6000)
          response.writeHead(200, { "content-type": "text/plain" }).end("Fetched")
        },
        "/empty": (_, response) => void response.writeHead(204).end()
      })
      await t.open({}, async ({ page }) => {
        for (const name of ["Fetch", "Push", "Empty"]) {
          await page.goto(`${site.origin}/`)
          const began = Date.now()
          await page.click(name)
          t.ok((await page.text()).includes("Still"), `what it reads after ${name}`)
          t.ok(Date.now() - began < 5000, `${name} took ${Date.now() - began} ms`)
        }
      })
    }
  ),
  behaviour(
    "input.click-many-times",
    "Clicks one button many times in a row, and each click counts",
    ["B1"],
    ["Page.test.ts:1167"],
    (t) =>
      t.on(
        html(`<button onclick="this.dataset.n=+(this.dataset.n??0)+1;document.title=this.dataset.n">Add</button>`),
        async (page) => {
          for (let i = 0; i < 10; i++) await page.click("Add")
          t.is(await page.title(), "10")
        }
      )
  ),

  // Interrupted

  behaviour(
    "input.typing-interrupted",
    "Lets go of every key when typing is interrupted, so what is typed later comes out plain",
    ["B1", "B3"],
    ["Input.test.ts:436", "Input.test.ts:357", "Track.test.ts:431"],
    (t) =>
      t.on(html(`${telling}<input id="note" aria-label="Note">`), async (page, _, site) => {
        await focus(page, "note")
        const typing = page.type("THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG")
        await told(t, site, "keydown")
        await typing.cancel()
        const typed = await valueOf(page, "note")
        t.ok("THE QUICK BROWN FOX JUMPS OVER THE LAZY DO".startsWith(typed), `it typed ${typed}`)
        await t.sleep(300)
        t.is(await valueOf(page, "note"), typed, "what is there a moment later")
        await page.type("z")
        const keys = await seen(page, "keydown", "keyup")
        t.is(balanced(keys), undefined, "keys that stay down")
        t.is(keys.slice(-2).map(({ key, shift }) => [key, shift]), [["z", false], ["z", false]])
      }, { presented: true })
  ),
  behaviour(
    "input.held-key-interrupted",
    "Lets go of a key that it holds down when it is interrupted",
    ["B1"],
    ["Input.test.ts:393", "Track.test.ts:431"],
    (t) =>
      t.on(html(`${telling}<input id="note" aria-label="Note">`), async (page, browser, site) => {
        await focus(page, "note")
        const { Effect, Page: P } = browser.lib as any
        const holding = t.library === "old"
          ? browser.run(page.raw.press("Shift+ArrowLeft", { holdMillis: 5000 }))
          : browser.run(P.holding(Effect.andThen(P.press("ArrowLeft"), Effect.sleep(5000)), "Shift"), page)
        await told(t, site, "keydown")
        await t.sleep(500)
        await holding.cancel()
        await page.type("x")
        const keys = await seen(page, "keydown", "keyup")
        t.is(balanced(keys), undefined, "keys that stay down")
        t.is(keys.at(-2)?.shift, false, "whether Shift is still down")
        t.is(await valueOf(page, "note"), "x")
        t.ok(keys.some(({ key }) => key === "ArrowLeft"), "the arrow key was pressed")
      })
  ),
  behaviour(
    "input.drag-interrupted",
    "Lets go of the pointer's button once when a drag is interrupted, so the next move drags nothing",
    ["B1", "B3"],
    ["Track.test.ts:431", "Track.test.ts:367"],
    async (t) => {
      for (const presented of [false, true]) {
        await t.on(
          html(`${telling}<div id="pad" style="width:1000px;height:600px">Pad</div>`),
          async (page, _, site) => {
            const dragging = page.drag({ x: 100, y: 100 }, { x: 900, y: 500 })
            await told(t, site, "mousedown")
            await dragging.cancel()
            await page.hover({ x: 200, y: 200 })
            const presses = (await seen(page, "mousedown", "mouseup")).map(({ type }) => type)
            t.is(presses, ["mousedown", "mouseup"], presented ? "presses, presented" : "presses")
          },
          { presented }
        )
      }
    }
  ),
  behaviour(
    "input.lost-in-the-middle",
    "Says that the page may have noticed when the connection breaks in the middle of typing",
    ["B1", "A9"],
    ["Input.test.ts:472"],
    async (t) => {
      const { relay, startChrome } = await import("../chrome.ts")
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const between = await relay(chrome.endpoint)
      t.after(between.close)
      await t.on(html(`${telling}<input id="note" aria-label="Note">`), async (page, _, site) => {
        await focus(page, "note")
        const typing = page.type("the quick brown fox jumps over the lazy dog").then(() => undefined, (error) => error)
        await told(t, site, "keydown")
        between.drop()
        const failure = await typing
        t.is(
          [failure?.reason, failure?.sent],
          ["browser lost", true],
          "why it failed, and whether the page may have noticed"
        )
      }, { endpoint: between.endpoint, presented: true })
    }
  ),

  // Going back, and failing to go

  behaviour(
    "input.back-in-a-frame",
    "Goes back where only a frame of the page went somewhere, and ends once that is so",
    ["A5"],
    ["Page.test.ts:627"],
    (t) =>
      t.on({
        "/": html(`<iframe id="child" src="/one"></iframe>`),
        "/one": html("<h1>One</h1>"),
        "/two": html("<h1>Two</h1>")
      }, async (page) => {
        const child = () =>
          page.evaluate(() => (document.getElementById("child") as HTMLIFrameElement).contentDocument?.body?.innerText)
        await t.until(async () => (await child()) === "One", "the frame")
        await page.evaluate(() => {
          ;(document.getElementById("child") as HTMLIFrameElement).contentWindow!.location.href = "/two"
        })
        await t.until(async () => (await child()) === "Two", "the frame's next page")
        const began = Date.now()
        await page.back()
        t.ok(Date.now() - began < 10_000, `it took ${Date.now() - began} ms`)
        await t.until(async () => (await child()) === "One", "the frame's first page again", 2000)
      })
  ),
  behaviour(
    "input.back-within-a-page",
    "Goes back in a page that changed only its address, and to one that it left",
    ["A5"],
    ["Page.test.ts:627"],
    (t) =>
      t.on({
        "/": html(
          `<h1 id="h">List</h1><button onclick="history.pushState(1,'','/item');h.textContent='Item'">Open</button><a href="/next">Next</a>
          <script>addEventListener("popstate",()=>h.textContent="List")</script>`
        ),
        "/next": html("<h1>Next</h1>")
      }, async (page) => {
        await page.click("Open")
        await page.back()
        t.ok((await page.text()).includes("List"), "the list again")
        await page.click("Next")
        await page.waitFor({ role: "heading", name: "Next" })
        await page.back()
        t.ok((await page.text()).includes("List"), "the list again after another page")
      })
  ),
  behaviour(
    "input.nothing-to-go-back-to",
    "Says that there is nothing to go back to in a new tab",
    ["A5"],
    ["Page.test.ts:627"],
    (t) =>
      t.on(html("<h1>One</h1>"), async (_, browser) => {
        const fresh = await browser.newPage()
        const failure = await t.fails(fresh.back())
        t.is(failure.sent, false, "whether the page may have noticed")
      })
  ),
  behaviour(
    "input.goto-refused",
    "Fails to go to an address where no server listens, and says that it didn't load",
    ["A5", "A9"],
    ["Page.test.ts:660"],
    (t) =>
      t.on(html("<h1>One</h1>"), async (page) => {
        await t.fails(page.goto("http://127.0.0.1:9/"), "not loaded")
        await t.fails(page.goto("http://127.0.0.1:1/"), "not loaded")
      })
  ),
  behaviour(
    "input.opens-a-busy-tab",
    "Knows of a tab that a click opened by the time the click ends, though that tab is too busy to answer",
    ["A3", "B1"],
    ["Page.test.ts:673"],
    (t) =>
      t.on({
        "/": html(`<a href="/busy" target="_blank">Open a busy tab</a>`),
        "/busy": html(`<h1>Busy</h1><script>const from=Date.now();while(Date.now()-from<4000);</script>`)
      }, async (page, browser) => {
        const before = (await browser.pages()).length
        const began = Date.now()
        await page.click("Open a busy tab")
        t.ok(Date.now() - began < 3500, `the click took ${Date.now() - began} ms`)
        t.is((await browser.pages()).length, before + 1, "tabs")
      })
  ),

  left(
    "input.long-schedules",
    "Refuses a text, a scroll or a repeated key that a person's pace would make last for minutes",
    ["B3"],
    ["Input.regressions.test.ts:125", "Presentation.test.ts:83", "Press.budget.test.ts:12"],
    "a bound of the old insides: each page's turns were kept free by refusing long plans. In the new one time is the program's"
  ),
  left(
    "input.input-times",
    "Stamps input with the time it was sent, however slow the way to the browser",
    ["B1"],
    ["Input.test.ts:113", "Input.test.ts:179", "Input.test.ts:207"],
    "the page gets the pace that the program sent: `performed.slow-connection` tests it as a page notices it"
  ),
  behaviour(
    "input.secret-once-focused",
    "Keeps what it typed to itself also where the field becomes one for a password only as it gets the cursor",
    ["B1", "A8"],
    ["Policy.test.ts:282"],
    (t) =>
      t.on(html(`<label>PIN <input id="pin" onfocus="this.type='password'"></label>`), async (page, browser) => {
        const acts = await acted(t, browser, page, async () => {
          await page.fill({ label: "PIN" }, "4321")
        })
        t.is(await valueOf(page, "pin"), "4321")
        t.is(acts.map(({ act, name, ok }) => [act, name, ok]), [["type", "PIN", true]])
        t.ok(!JSON.stringify(acts).includes("4321"), "the PIN shows in what is told")
      })
  ),
  behaviour(
    "input.cursor-moves-while-typing",
    "Where the page moves the cursor to a button in the middle of the typing, no space or letter presses that button",
    ["B1", "B2", "B3"],
    ["Policy.test.ts:618"],
    async (t) => {
      for (const presented of [false, true]) {
        await t.on(
          html(`${noting}<label>Query <input id="query"></label> <button id="danger">Delete order</button>
            <script>query.addEventListener("input", () => danger.focus())</script>`),
          async (page) => {
            const failed = await page.fill({ label: "Query" }, "a b").then(() => false, () => true)
            await t.sleep(200)
            const how = presented ? "presented" : "plain"
            // The release of the last letter may still come there.
            const got = (await seen(page, "keydown", "click")).filter(({ on }) => on === "danger")
            t.is(got.map(({ key, type }) => [type, key]), [], `what the button got, ${how}`)
            t.ok(failed || await valueOf(page, "query") === "a b", `it says that it typed all, ${how}`)
          },
          { patience: 1000, presented, guard: async () => true }
        )
      }
    }
  ),
  behaviour(
    "input.click-then-read-whole",
    "After a click to a page that comes in two parts, what the program reads next has the second one too",
    ["A5", "B1"],
    ["Page.test.ts:1116"],
    (t) =>
      t.on({
        "/": html(`<h1>Start</h1><a href="/parts">Go</a>`),
        "/parts": async (_, response) => {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
          response.write("<!doctype html><title>Parts</title><h1>The top</h1>")
          await t.sleep(300)
          response.end("<p>The bottom</p>")
        }
      }, async (page) => {
        await page.click("Go")
        const text = await page.text()
        t.ok(text.includes("The bottom"), `it read ${JSON.stringify(text)}`)
      })
  ),
  behaviour(
    "input.button-in-option",
    "Presses a button that lets the pointer through to the option around it, as a click there does",
    ["B1"],
    ["Policy.test.ts:1113"],
    (t) =>
      t.on(
        html(`<div role="option" aria-label="Report" onclick="document.title='opened'"
          style="position:absolute;left:100px;top:100px;width:300px;height:60px">
          <button style="pointer-events:none;width:100%;height:100%">Open</button></div>`),
        async (page) => {
          await page.click({ role: "button", name: "Open" })
          t.is(await page.title(), "opened")
        },
        { patience: 1000 }
      )
  ),
  behaviour(
    "input.scroll-spy",
    "Presses buttons out of view on a page that writes the place it is scrolled to into its address",
    ["B1", "B2"],
    ["Policy.test.ts:1482"],
    async (t) => {
      const far = `<div style="height:2500px"></div>`
      const ways = [{}, { guard: async () => true as const }, { guard: async () => true as const, presented: true }]
      for (const way of ways) {
        await t.on(
          html(`<h1>Top</h1>${far}<button id="one" onclick="this.dataset.n=1">Act</button>${far}
            <button id="two" onclick="this.dataset.n=1">Send</button>${far}
            <script>addEventListener("scroll", () => history.replaceState(null, "", "#y" + Math.round(scrollY / 500)))</script>`),
          async (page) => {
            await page.click("Act")
            await page.click("Send")
            const got = await page.evaluate(() => ["one", "two"].map((id) => document.getElementById(id)!.dataset["n"]))
            t.is(got, ["1", "1"], `the clicks, ${Object.keys(way).join(" and ") || "plain"}`)
          },
          way
        )
      }
    }
  ),
  behaviour(
    "input.back-same-address",
    "Goes back one step in a page whose steps all have the same address",
    ["A5"],
    ["Policy.test.ts:1600"],
    (t) =>
      t.on(html("<h1>Steps</h1>"), async (page, _, site) => {
        await page.evaluate(() => {
          history.replaceState({ step: "first" }, "", location.href)
          history.pushState({ step: "second" }, "", location.href)
        })
        await page.back()
        t.is(await page.evaluate(() => history.state?.step), "first")
        t.is(await page.url(), `${site.origin}/`)
      })
  ),
  behaviour(
    "input.select-what-isnt-there",
    "Choosing what a list doesn't have, or in something that is no list, fails and changes nothing",
    ["B1"],
    ["Policy.test.ts:1398"],
    (t) =>
      t.on(
        html(
          `<label>Coin <select id="coin" onchange="document.title='changed'"><option>Bitcoin</option><option>Ether</option>
          </select></label> <button>First</button>`
        ),
        async (page) => {
          const none = await t.fails(page.select({ label: "Coin" }, "Dogecoin"), "not found", "not usable")
          const other = await t.fails(page.select("First", "Bitcoin"), "not usable")
          t.is([none.sent, other.sent], [false, false], "whether the page may have noticed")
          t.is([await valueOf(page, "coin"), await page.title()], ["Bitcoin", "Test"])
        },
        { patience: 500 }
      )
  )
]
