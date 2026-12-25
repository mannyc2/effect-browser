/** What changed on a page, and the moments made of it. */
import { startChrome } from "../chrome.ts"
import type { Browser, Page, Task } from "../driver.ts"
import { behaviour, html, left, sleep, type Test } from "../harness.ts"
import { meddler } from "../meddle.ts"

/** One element's change, in the words of neither library. */
interface Told {
  readonly kind: "appeared" | "went" | "came and went" | "changed"
  readonly before: string | undefined
  readonly after: string | undefined
  readonly times: number
  /** The name of what was acted on, where the library says that the change followed an act. */
  readonly followed: string | undefined
}
const kinds: Record<string, Told["kind"]> = { appeared: "appeared", disappeared: "went", brief: "came and went" }
const toldByOld = async (browser: Browser, page: Page, changes: ReadonlyArray<any>): Promise<ReadonlyArray<Told>> => {
  const events: ReadonlyArray<any> = await browser.run(page.raw.recentEvents)
  return changes.map(({ after, before, cause, count, kind }) => {
    const act = cause === undefined ?
      undefined :
      events.findLast((event) => event._tag === "Action" && event.startedAt <= cause + 50 && cause <= event.at + 50)
    return {
      kind: kinds[kind] ?? "changed",
      before,
      after,
      times: count,
      followed: cause === undefined ? undefined : act?.subject?.name ?? "an act"
    }
  })
}
const toldByNew = (changes: ReadonlyArray<any>): ReadonlyArray<Told> =>
  changes.map(({ after, before, followed, kind, times }) => ({
    kind,
    before,
    after,
    times,
    followed: followed === undefined ? undefined : followed.element?.name ?? followed._tag
  }))

interface Watch {
  /** The net changes since the last time it was asked. */
  readonly next: () => Promise<ReadonlyArray<Told>>
  /** The net changes since it began. */
  readonly all: () => Promise<ReadonlyArray<Told>>
  /** All that it said so far, as data and in words. */
  readonly everything: () => Promise<string>
  /** How many it says it couldn't keep. */
  readonly lost: () => Promise<number>
  /** Why there are no more, if there are none. */
  readonly ended: () => Promise<string | undefined>
}
/** Watches the page's changes from now on. */
const watch = async (t: Test, browser: Browser, page: Page): Promise<Watch> => {
  const { Change, Effect, Moment, Page, Stream } = browser.lib as any
  if (t.library === "old") {
    // It hides what any field holds unless told, and then still what a secret one does.
    const read = (since?: any): Promise<any> =>
      browser.run(Change.read(page.raw, { unmask: true, ...(since !== undefined && { since }) }))
    const first = await read()
    let last = first
    return {
      next: async () => {
        last = await read(last)
        return toldByOld(browser, page, last.changes)
      },
      all: async () => toldByOld(browser, page, (await read(first)).changes),
      everything: async () => {
        const { changes } = await read(first)
        return JSON.stringify(changes) + changes.map((change: any) => Moment.describeChange(change)).join("\n")
      },
      lost: async () => (await read(first)).dropped,
      ended: () => read(first).then(() => undefined, (error) => error.reason)
    }
  }
  const seen: Array<any> = []
  let from = 0
  const task = browser.run(Stream.runForEach(Page.changes, (change: any) => Effect.sync(() => seen.push(change))), page)
  t.after(task.cancel)
  let ended: string | undefined
  task.then(() => ended = "ended", (error) => ended = error.reason)
  await sleep(500)
  return {
    next: () => {
      const changes = seen.slice(from)
      from = seen.length
      return Promise.resolve(toldByNew(Change.net(changes)))
    },
    all: () => Promise.resolve(toldByNew(Change.net(seen))),
    everything: () => Promise.resolve(JSON.stringify(seen) + Change.format(seen) + Change.format(Change.net(seen))),
    lost: () => Promise.resolve(0),
    ended: () => Promise.resolve(ended)
  }
}
const brief = (told: ReadonlyArray<Told>) => told.map(({ after, before, kind }) => [kind, before, after])

interface Seen {
  readonly told: ReadonlyArray<Told>
  /** The words of its prompt, and the prompt's pictures. */
  readonly words: string
  readonly pictures: ReadonlyArray<Uint8Array>
}
/** Reads moments of this length one after the other. `each` holds the reader up after each. */
const moments = (
  t: Test,
  browser: Browser,
  page: Page,
  length: number,
  each: (seen: Seen) => Promise<unknown> = () => Promise.resolve()
): { readonly seen: Array<Seen>; readonly task: Task<unknown> } => {
  const { Effect, Moment, Stream } = browser.lib as any
  const seen: Array<Seen> = []
  const note = (moment: any) =>
    Effect.promise(async () => {
      const parts: ReadonlyArray<any> = Moment.toPrompt(moment).content.flatMap(({ content }: any) => content)
      const one = {
        told: t.library === "old"
          ? await toldByOld(browser, page, moment.changes?.changes ?? [])
          : toldByNew(moment.changes),
        words: parts.flatMap(({ text, type }) => type === "text" ? [text] : []).join("\n"),
        pictures: parts.flatMap(({ data, type }) => type === "file" ? [data] : [])
      }
      seen.push(one)
      await each(one)
    })
  const read = (last?: any): any =>
    Effect.flatMap(
      Moment.read(page.raw, { frames: 1, unmask: true, ...(last !== undefined && { since: last }) }),
      (moment: any) =>
        Effect.andThen(
          last === undefined ? Effect.void : note(moment),
          Effect.andThen(Effect.sleep(length), Effect.suspend(() => read(moment)))
        )
    )
  return { seen, task: browser.run(t.library === "old" ? read() : Stream.runForEach(Moment.every(length), note), page) }
}

const size = { width: 800, height: 600 }
const say = (page: Page, text: string) =>
  page.evaluate(
    (text: string) => document.querySelector("#alerts")!.insertAdjacentHTML("beforeend", `<div>${text}</div>`),
    text
  )
const desk = html(
  `<h1>Desk</h1><div id=alerts></div><p>Bitcoin <b id=price>$61,240</b></p><p id=answer></p>
  <button id=menu>Menu</button>
  <form onsubmit="event.preventDefault(); setTimeout(() => answered.textContent = 'Order placed', 600)">
    <label>Amount <input id=amount></label><label>Password <input type=password></label><label>Card <input autocomplete="cc-number"></label>
    <button>Place order</button><output id=answered></output>
  </form>`
)

export default [
  behaviour(
    "changes.notice",
    "A notice that shows and goes is told as it came, as it went, and over both as one that came and went",
    ["E1"],
    ["Change.test.ts:375"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const watching = await watch(t, browser, page)
        await say(page, "Order placed")
        await sleep(500)
        t.is(brief(await watching.next()), [["appeared", undefined, "Order placed"]], "as it came")
        await page.evaluate(() => document.querySelector("#alerts div")!.remove())
        await sleep(500)
        t.is(brief(await watching.next()), [["went", "Order placed", undefined]], "as it went")
        const all = await watching.all()
        t.is(all.map(({ kind }) => kind), ["came and went"], "over both")
        t.is(all[0]!.after ?? all[0]!.before, "Order placed", "what it was")
        t.ok((await watching.everything()).includes("Order placed"), "the words")
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.short-notice",
    "A notice that shows for only a sixth of a second is told",
    ["E1"],
    ["Change.test.ts:375"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const watching = await watch(t, browser, page)
        for (const text of ["Saved", "Copied", "Sent"]) {
          await page.evaluate((text: string) => {
            document.querySelector("#alerts")!.innerHTML = `<div>${text}</div>`
            setTimeout(() => document.querySelector("#alerts")!.innerHTML = "", 170)
          }, text)
          await sleep(600)
        }
        const words = await watching.everything()
        t.is(["Saved", "Copied", "Sent"].filter((text) => !words.includes(text)), [], "notices that nobody was told of")
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.short-notice-on-a-long-page",
    "A notice that shows for a third of a second is told also on a page with thousands of rows",
    ["E1"],
    ["Change.test.ts:375"],
    async (t) => {
      const rows = Array.from(
        { length: 4000 },
        (_, i) => `<tr><td>Row ${i}</td><td><a href="#${i}">Open</a></td><td>${i * 7}</td></tr>`
      )
      await t.on(
        html(`<div id=alerts style="height:30px"></div><table>${rows.join("")}</table>`),
        async (page, browser) => {
          const watching = await watch(t, browser, page)
          await sleep(1500)
          for (const text of ["Saved", "Copied", "Sent"]) {
            await page.evaluate((text: string) => {
              document.querySelector("#alerts")!.innerHTML = `<div>${text}</div>`
              setTimeout(() => document.querySelector("#alerts")!.innerHTML = "", 330)
            }, text)
            await sleep(2500)
          }
          const words = await watching.everything()
          t.is(
            ["Saved", "Copied", "Sent"].filter((text) => !words.includes(text)),
            [],
            "notices that nobody was told of"
          )
        },
        { viewport: size }
      )
    }
  ),
  behaviour(
    "changes.shown-by-style",
    "What a class or a style shows and hides counts as come and gone",
    ["E1"],
    ["Change.test.ts:404"],
    async (t) => {
      const page = html(
        `<style>.closed{display:none}</style><p id=notice role=alert class=closed>Market closes early today</p><p id=tip style="display:none">Tip: limit orders</p><p>Rest</p>`
      )
      await t.on(page, async (page, browser) => {
        const watching = await watch(t, browser, page)
        await page.evaluate(() => {
          document.querySelector("#notice")!.classList.remove("closed")
          document.querySelector<HTMLElement>("#tip")!.style.display = "block"
        })
        await sleep(500)
        t.is(brief(await watching.next()).sort(), [
          ["appeared", undefined, "Market closes early today"],
          ["appeared", undefined, "Tip: limit orders"]
        ], "shown")
        await page.evaluate(() => document.querySelector("#notice")!.classList.add("closed"))
        await sleep(500)
        t.is(brief(await watching.next()), [["went", "Market closes early today", undefined]], "hidden")
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.shown-by-opacity",
    "A notice that waits wholly transparent in the page is told once a class lets it show, and once it hides again",
    ["E1"],
    ["Change.test.ts:404"],
    async (t) => {
      const page = html(
        `<style>.toast{opacity:0}.toast.show{opacity:1}</style><div class=toast role=alert>Order placed</div><p>Rest</p>`
      )
      await t.on(page, async (page, browser) => {
        const watching = await watch(t, browser, page)
        await page.evaluate(() => document.querySelector(".toast")!.classList.add("show"))
        await sleep(800)
        t.is(brief(await watching.next()), [["appeared", undefined, "Order placed"]], "as it shows")
        await page.evaluate(() => document.querySelector(".toast")!.classList.remove("show"))
        await sleep(800)
        t.is(brief(await watching.next()), [["went", "Order placed", undefined]], "as it hides")
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.moved",
    "Rows that only change places aren't told as gone and new",
    ["E1"],
    ["Change.test.ts:167"],
    async (t) => {
      await t.on(html(`<ul><li>Oslo</li><li>Bergen</li><li>Tromsø</li></ul><p>Rest</p>`), async (page, browser) => {
        const watching = await watch(t, browser, page)
        await page.evaluate(() => document.querySelector("ul")!.append(document.querySelector("li")!))
        await sleep(600)
        t.is(brief(await watching.next()).filter(([kind]) => kind !== "changed"), [])
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.unseen",
    "What nobody can see is no change: text that is hidden or wholly transparent",
    ["E1"],
    ["Change.test.ts:404"],
    async (t) => {
      const page = html(
        `<p>Fee <span id=a style="opacity:0">$1</span></p><p id=b style="display:none">$1</p><p id=c style="visibility:hidden">$1</p><p id=d>$1</p>`
      )
      await t.on(page, async (page, browser) => {
        const watching = await watch(t, browser, page)
        for (const id of ["a", "b", "c", "d"]) {
          await page.evaluate((id: string) => document.querySelector(`#${id}`)!.textContent = `$2 in ${id}`, id)
        }
        await sleep(500)
        t.is(brief(await watching.next()), [["changed", "$1", "$2 in d"]])
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.news-beside-a-ticker",
    "One piece of news is told as such beside a price that never stops changing",
    ["E1"],
    ["Change.test.ts:448"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const watching = await watch(t, browser, page)
        await page.evaluate(() => {
          let tick = 0
          setInterval(() => document.querySelector("#price")!.textContent = `$61,${300 + ++tick % 90}`, 100)
        })
        await sleep(700)
        await say(page, "Order placed")
        await sleep(1000)
        const all = await watching.all()
        const news = all.filter(({ after }) => after === "Order placed")
        t.is(news.map(({ kind, times }) => [kind, times]), [["appeared", 1]], "the news")
        const price = all.filter(({ after }) => after?.startsWith("$61,"))
        t.is(price.map(({ before, kind }) => [kind, before]), [["changed", "$61,240"]], "the price")
        t.ok(price[0]!.times > 5, `how often the price changed: ${price[0]!.times}`)
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.never-at-rest",
    "On a page that changes with each picture the newest value is told in the end, and the reader isn't left behind",
    ["E1"],
    ["Change.test.ts:448", "Change.test.ts:700"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const watching = await watch(t, browser, page)
        await page.evaluate(() => {
          let n = 0
          const price = document.querySelector("#price")!
          const draw = () => {
            price.textContent = `$${++n}`
            if (n < 300) requestAnimationFrame(draw)
            else price.textContent = "$1,000,000"
          }
          draw()
        })
        await t.until(
          () => page.evaluate(() => document.querySelector("#price")!.textContent === "$1,000,000"),
          "it ends",
          20_000
        )
        await sleep(700)
        const price = (await watching.all()).filter(({ after }) => after?.startsWith("$"))
        t.is(price.map(({ after, kind }) => [kind, after]), [["changed", "$1,000,000"]])
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.burst",
    "News from before a burst of hundreds of new lines is still told, and the burst too, or that it was too much",
    ["E1"],
    ["Change.test.ts:495"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const watching = await watch(t, browser, page)
        await say(page, "Order placed")
        await sleep(400)
        await page.evaluate(() =>
          document.querySelector("#answer")!.insertAdjacentHTML(
            "beforebegin",
            Array.from({ length: 300 }, (_, i) => `<b>Lot ${i}</b>`).join(" ")
          )
        )
        await sleep(1000)
        const all = await watching.all()
        t.is(all.filter(({ after }) => after === "Order placed").length, 1, "the news")
        const lots = all.filter(({ after }) => after?.startsWith("Lot "))
        const lost = await watching.lost()
        t.ok(lots.length + lost >= 300, `of 300 new lines ${lots.length} were told, and ${lost} said to be lost`)
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.feed-not-blamed-on-a-click",
    "A line that a chat adds by itself is not said to follow a click that did nothing",
    ["E1"],
    ["Change.test.ts:524"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const watching = await watch(t, browser, page)
        await page.evaluate(() => {
          let n = 0
          setInterval(
            () => document.querySelector("#alerts")!.insertAdjacentHTML("beforeend", `<div>Message ${++n}</div>`),
            600
          )
        })
        await sleep(3000)
        t.ok((await watching.next()).length >= 3, "the chat runs")
        await page.click("Menu")
        await sleep(2000)
        const lines = await watching.next()
        t.ok(lines.length >= 2, "the chat goes on")
        t.is(
          lines.filter(({ followed }) => followed !== undefined).map(({ after, followed }) => [after, followed]),
          [],
          "lines blamed on the click"
        )
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.tick-not-blamed-on-a-click",
    "A price that changes now and then is not said to follow a click that did nothing",
    ["E1"],
    ["Change.test.ts:524"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const watching = await watch(t, browser, page)
        const tick = (price: string) =>
          page.evaluate((price: string) => document.querySelector("#price")!.textContent = price, price)
        await tick("$61,250")
        await sleep(2500)
        await watching.next()
        await page.click("Menu")
        await tick("$61,260")
        await sleep(500)
        const told = await watching.next()
        t.is(told.map(({ after, before, followed }) => [before, after, followed]), [["$61,250", "$61,260", undefined]])
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.names-the-click",
    "A change says which click it followed: a menu, the dialog that opens from it, and an answer that comes later",
    ["E1"],
    ["Change.test.ts:580"],
    async (t) => {
      const page = desk.replace(
        "</body>",
        `<script>addEventListener("click", ({ target }) => {
          if (target.id === "menu") document.body.insertAdjacentHTML("beforeend", '<div role="menu" style="position:fixed;top:240px;left:400px"><button role="menuitem">Share</button></div>')
          else if (target.getAttribute("role") === "menuitem") document.body.insertAdjacentHTML("beforeend", '<div role="dialog" style="position:fixed;top:300px;left:400px">Share this page</div>')
        })</script></body>`
      )
      await t.on(page, async (page, browser) => {
        const watching = await watch(t, browser, page)
        await sleep(2000)
        for (const name of ["Menu", "Share", "Place order"]) {
          await page.click(name)
          await sleep(1200)
        }
        const all = await watching.all()
        const after = (text: string) => all.filter((one) => one.after === text).map(({ followed }) => followed)
        t.is([after("Share"), after("Share this page"), after("Order placed")], [["Menu"], ["Share"], ["Place order"]])
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.secrets",
    "What a field for a password or a card holds is in no change, and that the field changed is",
    ["E1"],
    ["Change.test.ts:650"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const watching = await watch(t, browser, page)
        await page.fill({ label: "Password" }, "correct-horse")
        await sleep(400)
        await page.fill({ label: "Card" }, "4111 1111 1111 1111")
        await sleep(400)
        const all = await watching.all()
        const words = await watching.everything()
        t.is(["correct-horse", "4111 1111"].filter((text) => words.includes(text)), [], "secrets told")
        t.ok(all.length >= 2, `both fields are told: ${JSON.stringify(all)}`)
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.in-turn",
    "Each change is told once, from what was there before it to what came",
    ["E1"],
    ["Change.test.ts:700"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const watching = await watch(t, browser, page)
        const got: Array<unknown> = []
        for (const price of ["$1", "$2", "$3", "$4"]) {
          await page.evaluate((price: string) => document.querySelector("#price")!.textContent = price, price)
          await sleep(400)
          got.push(...brief(await watching.next()))
        }
        t.is(got, [["changed", "$61,240", "$1"], ["changed", "$1", "$2"], ["changed", "$2", "$3"], [
          "changed",
          "$3",
          "$4"
        ]])
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.next-page",
    "After going to another page, on the same site or another, what changes there is told from its beginning",
    ["E1"],
    ["Change.test.ts:700", "Change.lifetime.test.ts:12"],
    async (t) => {
      const next = html(
        `<p id=state>Loading</p><script>setTimeout(() => state.textContent = "Ready at last", 900)</script>`
      )
      await t.on({ "/": desk, "/next": next }, async (page, browser, site) => {
        const watching = await watch(t, browser, page)
        for (const origin of [site.origin, site.other]) {
          await page.goto(`${origin}/next`)
          await sleep(1200)
          t.ok(
            (await watching.next()).some(({ after }) => after?.includes("Ready at last")),
            `told on ${origin === site.other ? "another" : "the same"} site`
          )
          await page.evaluate(() => document.querySelector("#state")!.textContent = "Ready again")
          await sleep(500)
          t.is(brief(await watching.next()), [["changed", "Ready at last", "Ready again"]], "after that")
        }
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.title",
    "A new title of the page is told, as where a mailbox counts its letters there",
    ["E1"],
    ["Change.test.ts:700"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const watching = await watch(t, browser, page)
        await page.evaluate(() => document.title = "(3) Inbox")
        await sleep(500)
        t.ok((await watching.everything()).includes("(3) Inbox"), "the title is told")
      }, { viewport: size })
    }
  ),
  behaviour(
    "moments.none-missed-or-twice",
    "Moments one after the other hold each change once, in order, also for a reader who takes longer than a moment",
    ["E2"],
    ["Moment.test.ts:604", "Moment.test.ts:317"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const reading = moments(t, browser, page, 500, () => sleep(900))
        await sleep(1500)
        await page.evaluate(() => {
          let n = 0
          const timer = setInterval(() => {
            document.querySelector("#alerts")!.insertAdjacentHTML("afterbegin", `<div>Line ${++n}.</div>`)
            if (n > 6) document.querySelector("#alerts")!.lastElementChild!.remove()
            if (n === 30) clearInterval(timer)
          }, 200)
        })
        await t.until(
          () => reading.seen.some(({ words }) => words.includes("Line 30.")),
          "the last line is told",
          20_000
        )
        await sleep(2000)
        await reading.task.cancel()
        const lines = reading.seen.flatMap(({ told }) =>
          told.filter(({ kind }) => kind !== "went").map(({ after }) => Number(/Line (\d+)/.exec(after ?? "")?.[1]))
        )
        t.is([...lines].sort((a, b) => a - b), Array.from({ length: 30 }, (_, i) => i + 1), "the lines told")
      }, { viewport: size })
    }
  ),
  behaviour(
    "moments.picture-is-the-end",
    "A moment's picture isn't older than the changes it tells",
    ["E2"],
    ["Moment.test.ts:801", "Change.test.ts:650", "Capture.test.ts:761"],
    async (t) => {
      const page = html(
        `<style>html,body{height:100%;overflow:hidden}</style><p style="background:#fff">Step <b id=step>0</b></p><script>
        let n = 0; setInterval(() => { step.textContent = ++n; document.body.style.background = "rgb(" + n % 8 * 32 + "," + (n >> 3) % 8 * 32 + ",0)" }, 150)</script>`
      )
      await t.on(page, async (page, browser) => {
        const reading = moments(t, browser, page, 700)
        await t.until(() => reading.seen.length >= 6, "six moments", 20_000)
        await reading.task.cancel()
        const tab = await browser.newPage()
        for (const { pictures, told } of reading.seen) {
          const step = Number(told.findLast(({ after }) => /^\d+$/.test(after ?? ""))?.after)
          const [red, green] = await tab.evaluate(async (text: string) => {
            const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))]))
            const canvas = new OffscreenCanvas(1, 1).getContext("2d")!
            canvas.drawImage(bitmap, 400, 400, 1, 1, 0, 0, 1, 1)
            return [...canvas.getImageData(0, 0, 1, 1).data]
          }, Buffer.from(pictures.at(-1)!).toString("base64"))
          const shown = Math.round(green! / 32) * 8 + Math.round(red! / 32)
          // A picture is stamped with some doubt, so one step is nothing.
          const ahead = (shown - step + 65) % 64
          t.ok(ahead < 32, `it tells step ${step}, and its picture shows step ${shown}, of 64`)
        }
      }, { viewport: size })
    }
  ),
  behaviour(
    "moments.click-that-leads-on",
    "A moment in which a click led to another page names what was clicked, and the page",
    ["E2"],
    ["Moment.test.ts:649", "Moment.test.ts:685"],
    async (t) => {
      const form = html(`<h1>Form</h1><a href="/next">Next page</a>`)
      await t.on({ "/": form, "/next": html("<h1>The next page</h1>", "Second") }, async (page, browser) => {
        const reading = moments(t, browser, page, 1500)
        await sleep(2000)
        await page.click("Next page")
        await sleep(4500)
        await reading.task.cancel()
        const words = reading.seen.map(({ words }) => words).join("\n")
        t.ok(words.includes("Next page"), `it names the link: ${words}`)
        t.ok(/The next page|Second|\/next/.test(words), `it names the page: ${words}`)
      }, { viewport: size })
    }
  ),
  behaviour(
    "moments.no-picture",
    "When a picture can't be taken, what changed isn't lost, and the moments go on",
    ["E2"],
    ["Moment.test.ts:895", "Moment.test.ts:252"],
    async (t) => {
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const relay = await meddler(chrome.endpoint)
      t.after(relay.close)
      const site = await t.site({ "/": desk })
      await t.open({ endpoint: relay.endpoint }, async (browser) => {
        const { page } = browser
        await page.goto(`${site.origin}/`)
        const reading = moments(t, browser, page, 1000)
        let ended: unknown
        reading.task.catch((error) => ended = error.message)
        await sleep(1500)
        relay.decide = ({ method, what }) =>
          what === "command" && method === "Page.captureScreenshot"
            ? { refuse: "the page could not answer" }
            : undefined
        await say(page, "Order placed")
        await sleep(2500)
        relay.decide = () => undefined
        await say(page, "Order shipped")
        await sleep(3000)
        t.is(ended, undefined, "why the moments ended")
        await reading.task.cancel()
        const words = reading.seen.map(({ words }) => words).join("\n")
        t.is(
          ["Order placed", "Order shipped"].filter((text) => !words.includes(text)),
          [],
          "changes that no moment tells"
        )
      })
    }
  ),
  behaviour(
    "moments.on-the-way",
    "Moments go on while the page goes from one page to the next",
    ["E2"],
    ["Moment.test.ts:604", "Moment.test.ts:685"],
    async (t) => {
      await t.on({ "/": desk, "/step": html("<h1>Step</h1>") }, async (page, browser, site) => {
        const reading = moments(t, browser, page, 150)
        let ended: unknown
        reading.task.catch((error) => ended = error.message)
        for (let i = 0; i < 40; i++) {
          await page.goto(`${site.origin}/step?n=${i}`)
          await sleep(i * 37 % 150)
        }
        await sleep(11_000)
        const had = reading.seen.length
        await page.evaluate(() => document.querySelector("h1")!.textContent = "Arrived")
        await sleep(3000)
        t.ok(
          ended !== undefined || reading.seen.slice(had).some(({ words }) => words.includes("Arrived")),
          `no moment tells what changed at last. There were ${had} before`
        )
        t.is(ended, undefined, "why the moments ended")
        await reading.task.cancel()
      }, { viewport: size })
    },
    { limit: 120_000 }
  ),
  behaviour(
    "moments.only-drawn",
    "On a page that only draws, as a game does, moments come with a picture and tell of no words",
    ["E2"],
    ["Moment.test.ts:553", "Moment.test.ts:277"],
    async (t) => {
      const game = html(`<canvas id=c width=400 height=300></canvas><script>let turn = 0; const g = c.getContext("2d");
        (function draw() { g.fillStyle = "hsl(" + turn++ * 7 + ",80%,40%)"; g.fillRect(0, 0, 400, 300); requestAnimationFrame(draw) })()</script>`)
      await t.on(game, async (page, browser) => {
        const reading = moments(t, browser, page, 600)
        await t.until(() => reading.seen.length >= 3, "three moments", 15_000)
        await reading.task.cancel()
        for (const { pictures, told } of reading.seen) {
          t.is([told.length, pictures.length], [0, 1], "changes and pictures")
          t.ok(pictures[0]![0] === 0xff && pictures[0]![1] === 0xd8, "a JPEG")
        }
      }, { viewport: size })
    }
  ),
  behaviour(
    "moments.at-rest",
    "Once the page is at rest, a moment tells of no change, or there is none",
    ["E2"],
    ["Moment.test.ts:222", "Moment.test.ts:277"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const reading = moments(t, browser, page, 500)
        await sleep(700)
        await say(page, "Order placed")
        await t.until(() => reading.seen.some(({ words }) => words.includes("Order placed")), "a moment tells it")
        const had = reading.seen.length
        await sleep(3000)
        await reading.task.cancel()
        t.is(reading.seen.slice(had).flatMap(({ told }) => brief(told)), [], "what later moments tell")
      }, { viewport: size })
    }
  ),
  behaviour(
    "moments.secrets",
    "The words of a moment hold no password, neither from a field nor from an address",
    ["E2"],
    ["Change.test.ts:650", "Moment.test.ts:134"],
    async (t) => {
      await t.on({ "/": desk, "/in": desk }, async (page, browser, site) => {
        const reading = moments(t, browser, page, 700)
        await page.goto(`${site.origin}/in?access_token=tr0ub4dor&view=all`)
        await page.fill({ label: "Password" }, "correct-horse")
        await sleep(2500)
        await reading.task.cancel()
        const words = reading.seen.map(({ words }) => words).join("\n")
        t.ok(reading.seen.length > 0, "there are moments")
        t.is(["tr0ub4dor", "correct-horse"].filter((text) => words.includes(text)), [], "secrets in the words")
      }, { viewport: size })
    }
  ),
  behaviour(
    "changes.page-closes",
    "When the page closes, whoever follows its changes is told",
    ["E1"],
    ["Change.lifetime.test.ts:12"],
    async (t) => {
      await t.on(desk, async (_, browser, site) => {
        const other = await browser.newPage(`${site.origin}/`)
        const watching = await watch(t, browser, other)
        t.is(await watching.ended(), undefined, "before")
        await other.close()
        const ended = await t.until(watching.ended, "it ends", 8000)
        t.ok(["ended", "page gone"].includes(ended!), `how it ends: ${ended}`)
      }, { viewport: size })
    }
  ),
  left(
    "changes.out-of-view",
    "What changes further down the page, out of the window, is no change",
    ["E1"],
    ["Change.test.ts:404"],
    "the new library tells of the whole page, as its outline does"
  ),
  left(
    "changes.range",
    "A number that changed often is told with its lowest and its highest",
    ["E1"],
    ["Change.test.ts:167", "Change.test.ts:448"],
    "a form only the old library has: the new one's stream has each value, so a program can take them itself"
  ),
  behaviour(
    "changes.busy-reader",
    "A program that takes its time over one change still hears of a notice that came and went meanwhile",
    ["E1"],
    ["Change.test.ts:93", "Change.test.ts:495"],
    async (t) => {
      await t.on(desk, async (page, browser) => {
        const { Change, Effect, Page, Stream } = browser.lib as any
        const heard: Array<string> = []
        const take = async (changes: ReadonlyArray<any>) => {
          if (changes.length === 0) return
          heard.push(JSON.stringify(changes))
          await sleep(2500)
        }
        const read = (last: any): any =>
          Effect.flatMap(Change.read(page.raw, { unmask: true, since: last }), (now: any) =>
            Effect.andThen(
              Effect.promise(() => take(now.changes)),
              Effect.andThen(Effect.sleep(100), Effect.suspend(() => read(now)))
            ))
        const reader = t.library === "old"
          ? browser.run(Effect.flatMap(Change.read(page.raw, { unmask: true }), read))
          : browser.run(Stream.runForEach(Page.changes, (change: any) => Effect.promise(() => take([change]))), page)
        t.after(reader.cancel)
        await sleep(500)
        await say(page, "First")
        await t.until(() => heard.some((one) => one.includes("First")), "it hears of the first")
        await say(page, "Refused")
        await sleep(700)
        await page.evaluate(() => document.querySelector("#alerts")!.lastElementChild!.remove())
        await t.until(() => heard.some((one) => one.includes("Refused")), "it hears of the second", 8000)
      }, { viewport: size })
    }
  ),
  left(
    "changes.idle",
    "Watching stops when nobody has asked for two minutes, also in the middle of a navigation, and starts again when asked",
    ["E1"],
    ["Change.lifetime.test.ts:12", "Change.lifetime.test.ts:101", "Change.lifetime.test.ts:152"],
    "only the old library's record runs out; the new one watches while a stream is read"
  ),
  left(
    "moments.earlier",
    "A moment of the last seconds, or of a stretch that ended a while ago, for pictures shown late",
    ["E2"],
    ["Moment.test.ts:744", "Moment.test.ts:776", "Moment.test.ts:801", "Moment.test.ts:356", "Moment.test.ts:397"],
    "the new library's changes begin when they are asked for, as its documentation says: from now on"
  ),
  left(
    "moments.still-under-way",
    "A moment says which values were still changing at its end, which had settled, and for how long the page was still",
    ["E2"],
    ["Moment.test.ts:854", "Moment.test.ts:408", "Moment.test.ts:468", "Change.test.ts:284"],
    "a form only the old library has; the new one says in how many steps a value came to be"
  )
]
