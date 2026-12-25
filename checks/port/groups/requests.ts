/** Rules that answer, refuse or let go what pages ask of the network. What counts is what the server got to see. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { startChrome } from "../chrome.ts"
import type { Answer, Options, Page, Request } from "../driver.ts"
import { type Behaviour, behaviour, html, left, type Served, type Site, sleep, type Test } from "../harness.ts"
import { meddler, tellChrome } from "../meddle.ts"

const later = () => {
  let go = () => {}
  const done = new Promise<void>((open) => {
    go = open
  })
  return { done, go }
}
const js = (source: string): Served => (_, response) =>
  void response.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(source)
const pathOf = (url: string) => new URL(url).pathname

/** Rules that refuse what is under `/no/`, let go the rest that is under `/yes/`, and keep what they were asked. */
const rules = () => {
  const asked: Array<string> = []
  const requests: Options["requests"] = {
    patterns: ["*/no/*", "*/yes/*"],
    decide: async ({ method, url }) => {
      asked.push(`${method} ${pathOf(url)}`)
      return pathOf(url).startsWith("/no/") ? "block" : "pass"
    }
  }
  return { asked, requests }
}
/** The requests the server got that the rules should have kept from it. */
const leaked = ({ seen }: Site) => seen.filter((one) => /^\w+ \/no\//.test(one))
/** Runs in the page: posts to an address, and says how that ended. */
const post = (page: Page, to: string) =>
  page.evaluate((to: string) => fetch(to, { method: "POST", body: "private" }).then(() => "went", () => "failed"), to)

/** Opens a browser with rules on the page at `/`. */
const under = (
  t: Test,
  pages: Record<string, Served>,
  patterns: ReadonlyArray<string>,
  decide: (request: Request) => Promise<Answer>,
  use: Parameters<Test["on"]>[1]
) => t.on(pages, use, { requests: { patterns, decide } })

/** Sends bodies of one kind, and compares what the rule read with what the server got. */
const bodies = (
  id: string,
  says: string,
  from: ReadonlyArray<string>,
  /** Runs in the page. */
  make: () => ReadonlyArray<BodyInit>,
  mayRefuse: boolean
) =>
  behaviour(id, says, ["A6"], from, async (t) => {
    const read: Array<string> = []
    await under(t, { "/": html("Here"), "/post": "Got it" }, ["*/post"], async (request) => {
      read.push(await request.body())
      return "pass"
    }, async (page, _, site) => {
      const ended = await page.evaluate(async (make: string) => {
        const ended: Array<string> = []
        for (const body of new Function(`return (${make})()`)()) {
          ended.push(await fetch("/post", { method: "POST", body }).then(() => "went", () => "failed"))
        }
        return ended
      }, make.toString())
      if (!mayRefuse) t.is(ended, ended.map(() => "went"), "how they ended")
      const size = (one: string) => `${one.length} letters, ${one.slice(0, 40)}…`
      t.is(
        site.bodies.map((body) => [size(body), read.includes(body)]),
        site.bodies.map((body) => [size(body), true]),
        `whether a rule read what the server got (it read ${read.map(size).join(", ")})`
      )
      if (!mayRefuse) t.is(site.bodies.length, ended.length, "how many the server got")
    })
  })

/** Starts a worker of one kind, which posts to an address when told, and says how that ended. */
const workers = {
  "/dedicated.js": js(`onmessage = ({ data }) => fetch(data, { method: "POST", body: "private" })
    .then(() => postMessage("went"), () => postMessage("failed")); postMessage("ready")`),
  "/shared.js": js(
    `onconnect = ({ ports: [port] }) => { port.onmessage = ({ data }) => fetch(data, { method: "POST", body: "private" })
    .then(() => port.postMessage("went"), () => port.postMessage("failed")); port.postMessage("ready") }`
  ),
  "/service.js": js(`oninstall = () => skipWaiting(); onactivate = (e) => e.waitUntil(clients.claim())
    onmessage = ({ data, ports: [port] }) => fetch(data, { method: "POST", body: "private" })
    .then(() => port.postMessage("went"), () => port.postMessage("failed"))`)
}
type Kind = "dedicated" | "shared" | "service"
const start = (page: Page, kind: Kind) =>
  page.evaluate(async (kind: Kind) => {
    const all = window as any
    if (kind === "service") {
      await navigator.serviceWorker.register("/service.js")
      await navigator.serviceWorker.ready
      return
    }
    await new Promise((ready) => {
      if (kind === "dedicated") {
        all.dedicated = new Worker("/dedicated.js")
        all.dedicated.onmessage = ready
      } else {
        all.shared = new SharedWorker("/shared.js").port
        all.shared.onmessage = ready
      }
    })
  }, kind)
const postFrom = (page: Page, kind: Kind, to: string) =>
  page.evaluate(({ kind, to }: { kind: Kind; to: string }) =>
    new Promise<string>((say) => {
      const all = window as any
      if (kind === "service") {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = ({ data }) => say(data)
        void navigator.serviceWorker.ready.then(({ active }) => active!.postMessage(to, [port2]))
      } else {
        all[kind].onmessage = ({ data }: MessageEvent) => say(data)
        all[kind].postMessage(to)
      }
    }), { kind, to })

export default [
  behaviour(
    "requests.redirects",
    "A refused address isn't reached by way of a redirect either",
    ["A6"],
    ["Requests.test.ts:8", "Requests.scope.test.ts:135"],
    async (t) => {
      const { asked, requests } = rules()
      const to = (status: number, location: string): Served => (_, response) =>
        void response.writeHead(status, { location }).end()
      await t.on({
        "/": html("Here"),
        "/yes/one": to(302, "/yes/two"),
        "/yes/two": to(307, "/no/end"),
        "/yes/post": to(307, "/no/post"),
        "/no/end": "Reached",
        "/no/post": "Reached"
      }, async (page, _, site) => {
        t.is(await post(page, "/yes/post"), "failed", "a post that is sent on")
        await t.fails(page.goto(`${site.origin}/yes/one`))
        t.is(
          asked,
          ["POST /yes/post", "POST /no/post", "GET /yes/one", "GET /yes/two", "GET /no/end"],
          "what the rules were asked"
        )
        t.is(leaked(site), [], "what got through")
      }, { requests: requests! })
    }
  ),
  behaviour(
    "requests.popups",
    "The first request of a window that a page opens is judged like any other",
    ["A6"],
    ["Requests.scope.test.ts:135"],
    async (t) => {
      const { asked, requests } = rules()
      await t.on({
        "/": html(
          `<a href="/no/link" target="_blank">Link</a> <a href="/no/apart" target="_blank" rel="noopener">Apart</a>
          <button onclick="window.open('/no/script')">Script</button>
          <button onclick="const w = window.open(''); w.location = '/no/late'">Late</button>
          <form action="/no/form" method="post" target="_blank"><button>Form</button></form>`
        )
      }, async (page, browser, site) => {
        for (const name of ["Link", "Apart", "Script", "Late", "Form"]) await page.click(name)
        await t.until(() => asked.length >= 5, "five questions")
        t.is(
          [...asked].sort(),
          ["GET /no/apart", "GET /no/late", "GET /no/link", "GET /no/script", "POST /no/form"],
          "what the rules were asked"
        )
        await t.sleep(300)
        t.is(leaked(site), [], "what got through")
        t.ok((await browser.pages()).length > 0, "the browser is there")
        await page.goto(`${site.origin}/`)
      }, { requests: requests! })
    }
  ),
  behaviour(
    "requests.frames",
    "Rules hold in frames, of the page's own site and of another, and in frames inside those",
    ["A6"],
    ["Requests.scope.test.ts:135", "Requests.scope.test.ts:310"],
    async (t) => {
      const { asked, requests } = rules()
      const frame = (name: string, inner = "") =>
        html(`<script>fetch("/no/${name}", { method: "POST", body: "private" }).then(() => "went", () => "failed")
          .then((how) => fetch("/how/${name}/" + how))</script>${inner}`)
      await t.on({
        "/": html(`<div id=place></div>`),
        "/own": frame("own", `<iframe src="/own-inner"></iframe>`),
        "/own-inner": frame("own-inner"),
        "/other": (_, response) =>
          void response.writeHead(200, { "content-type": "text/html" }).end(
            frame("other", `<iframe src="/other-inner"></iframe><iframe src="/no/document"></iframe>`)
          ),
        "/other-inner": frame("other-inner")
      }, async (page, _, site) => {
        await page.evaluate((all: ReadonlyArray<string>) => {
          for (const src of all) document.body.append(Object.assign(document.createElement("iframe"), { src }))
        }, ["/own", `${site.other}/other`])
        const how = ["own", "own-inner", "other", "other-inner"].map((name) => `GET /how/${name}/failed`)
        await t.until(() => how.every((one) => site.seen.includes(one)), "all four said how it went").catch(() => {})
        t.is(site.seen.filter((one) => one.includes("/how/")).sort(), [...how].sort(), "how the frames' requests ended")
        await t.until(() => asked.includes("GET /no/document"), "the frame's document was asked about")
        t.is(leaked(site), [], "what got through")
      }, { requests: requests! })
    }
  ),
  behaviour(
    "requests.workers",
    "Rules hold for a page's workers: its own, shared ones and a service worker",
    ["A6"],
    ["Requests.scope.test.ts:135", "Requests.workers.test.ts:17"],
    async (t) => {
      const { asked, requests } = rules()
      await t.on({ "/": html("Here"), ...workers }, async (page, _, site) => {
        for (const kind of ["dedicated", "shared", "service"] as const) {
          await start(page, kind)
          t.is(await postFrom(page, kind, `/no/${kind}`), "failed", `the ${kind} worker's request`)
          t.is(await postFrom(page, kind, `/yes/${kind}`), "went", `the ${kind} worker's other request`)
        }
        t.is(leaked(site), [], "what got through")
        t.is(asked.filter((one) => one.startsWith("POST")).length, 6, "how often the rules were asked")
      }, { requests: requests! })
    }
  ),
  ...(["dedicated", "service", "shared"] as const).map((kind) =>
    behaviour(
      `requests.older-${kind}-worker`,
      `Rules hold for ${
        kind === "dedicated" ? "a page's worker" : `a ${kind} worker`
      } that ran before them, or the program is told that they can't`,
      ["A6"],
      ["Requests.workers.test.ts:17"],
      async (t) => {
        const chrome = await startChrome(t.chrome)
        t.after(chrome.close)
        const { requests } = rules()
        const site = await t.site({ "/": html("Here"), ...workers })
        await t.open({ endpoint: chrome.endpoint }, async ({ page }) => {
          await page.goto(`${site.origin}/`)
          await start(page, kind)
          t.is(await postFrom(page, kind, "/yes/before"), "went", "before there are rules")
          const ran = t.open({ endpoint: chrome.endpoint, requests: requests! }, async () => {
            t.is(await postFrom(page, kind, `/no/${kind}`), "failed", "the worker's request under the rules")
          })
          if (kind !== "shared") await ran
          else await ran.catch((error) => t.ok(error.name === "Failure", String(error)))
          t.is(leaked(site), [], "what got through")
        })
      }
    )
  ),
  behaviour(
    "requests.older-pages",
    "Rules hold for a tab and its frames that were open before them",
    ["A6"],
    ["Requests.scope.test.ts:447"],
    async (t) => {
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const { requests } = rules()
      const frame = html(`<script>onmessage = ({ data }) => { frames[0]?.postMessage(data + "-inner", "*")
        fetch(data, { method: "POST", body: "private" }).then(() => "went", () => "failed").then((how) => fetch("/how" + data + "/" + how)) }</script>`)
      const site = await t.site({
        "/": html("Here"),
        "/outer": frame.replace("</body>", `<iframe src="/inner"></iframe></body>`),
        "/inner": frame
      })
      await t.open({ endpoint: chrome.endpoint }, async ({ page }) => {
        await page.goto(`${site.origin}/`)
        await page.evaluate(
          (src: string) =>
            new Promise((loaded) =>
              document.body.append(Object.assign(document.createElement("iframe"), { src, onload: loaded }))
            ).then(() => {}),
          `${site.other}/outer`
        )
        await t.open({ endpoint: chrome.endpoint, requests: requests! }, async () => {
          t.is(await post(page, "/no/page"), "failed", "the page's request")
          await page.evaluate(() => frames[0]!.postMessage("/no/frame", "*"))
          const how = ["GET /how/no/frame/failed", "GET /how/no/frame-inner/failed"]
          await t.until(() => how.every((one) => site.seen.includes(one)), "both frames were refused").catch(() => {})
          t.is(
            site.seen.filter((one) => one.includes("/how/")).sort(),
            [...how].sort(),
            "how the frames' requests ended"
          )
        })
        t.is(leaked(site), [], "what got through")
      })
    }
  ),
  behaviour(
    "requests.added-later",
    "A rule that begins while a page is open holds for what that page asks from then on",
    ["A6"],
    ["Requests.scope.test.ts:447"],
    async (t) => {
      const site = await t.site({
        "/": html(
          `<button onclick="fetch('/no/fetch', { method: 'POST', body: 'private' }).catch(() => {})">Fetch</button>
          <button onclick="new Image().src = '/no/image'">Image</button>`
        )
      })
      const { requests } = rules()
      const use = async (page: Page) => {
        await page.click("Fetch")
        await page.click("Image")
        await t.sleep(500)
      }
      if (t.library === "new") {
        await t.open({}, async (browser) => {
          await browser.page.goto(`${site.origin}/`)
          const { Browser, Effect } = browser.lib as any
          const refusing = Browser.onRequest("*/no/*", Browser.block)
          await browser.run(refusing(Effect.promise(() => use(browser.page))))
        })
      } else {
        // Here only a browser as a whole has rules, so they begin with a second connection to it.
        const chrome = await startChrome(t.chrome)
        t.after(chrome.close)
        await t.open({ endpoint: chrome.endpoint }, async ({ page }) => {
          await page.goto(`${site.origin}/`)
          await t.open({ endpoint: chrome.endpoint, requests: requests! }, () => use(page))
        })
      }
      t.is(leaked(site), [], "what got through")
    }
  ),
  behaviour(
    "requests.farewells",
    "What a page sends in the background or as it is left is judged too",
    ["A6"],
    ["Requests.scope.test.ts:135"],
    async (t) => {
      const { asked, requests } = rules()
      await t.on({
        "/": html(`<script>
          navigator.sendBeacon("/no/beacon", "private")
          fetch("/no/kept", { method: "POST", body: "private", keepalive: true }).catch(() => {})
          addEventListener("pagehide", () => {
            navigator.sendBeacon("/no/last-beacon", "private")
            fetch("/no/last-kept", { method: "POST", body: "private", keepalive: true }).catch(() => {})
          })</script>`),
        "/next": html("Next")
      }, async (page, _, site) => {
        await page.goto(`${site.origin}/next`)
        await t.until(() => asked.length >= 4, "four questions").catch(() => {})
        t.is(
          [...asked].sort(),
          ["beacon", "kept", "last-beacon", "last-kept"].map((name) => `POST /no/${name}`),
          "what the rules were asked"
        )
        await t.sleep(300)
        t.is(leaked(site), [], "what got through")
      }, { requests: requests! })
    }
  ),
  behaviour(
    "requests.forms",
    "A form that is sent is judged with what is in it",
    ["A6"],
    ["Requests.scope.test.ts:135", "Requests.body.test.ts:28"],
    async (t) => {
      const asked: Array<string> = []
      await under(
        t,
        {
          "/": html(
            `<form method="post" action="/order"><label>Dish <input name="dish"></label><button>Order</button></form>`
          ),
          "/order": html("Thanks", "Thanks")
        },
        ["*/order"],
        async (request) => {
          const body = await request.body()
          asked.push(`${request.method} ${body}`)
          return body.includes("snails") ? "block" : "pass"
        },
        async (page, _, site) => {
          await page.fill({ label: "Dish" }, "snails & chips")
          await page.click("Order").catch(() => {})
          await t.until(() => asked.length > 0, "a question")
          await t.sleep(300)
          t.is(site.bodies, [], "what the server got of the refused one")
          await page.goto(`${site.origin}/`)
          await page.fill({ label: "Dish" }, "soup & bread")
          await page.click("Order")
          t.ok(await page.waitFor({ text: "Thanks" }), "the other one is taken")
          t.is(asked, ["POST dish=snails+%26+chips", "POST dish=soup+%26+bread"], "what the rule was asked")
          t.is(site.bodies, ["dish=soup+%26+bread"], "what the server got")
        }
      )
    }
  ),
  behaviour(
    "requests.answers",
    "A rule answers in place of the network, in any script, also for a tab's first page",
    ["A6"],
    ["Requests.fulfill.test.ts:12"],
    async (t) => {
      const text = "Receipt ✓ 日本語 – 12 €"
      await t.open({
        requests: {
          patterns: ["https://made-up.test/*"],
          decide: async ({ url }) =>
            url.endsWith("/data")
              ? { body: JSON.stringify({ text }), type: "application/json", status: 201 }
              : { body: html(`<h1>${text}</h1>`, "Made up") }
        }
      }, async (browser) => {
        const page = await browser.newPage("https://made-up.test/doc")
        t.is([await page.title(), await page.url()], ["Made up", "https://made-up.test/doc"], "the page")
        t.ok((await page.text()).includes(text), `its text: ${await page.text()}`)
        t.is(
          await page.evaluate(() => fetch("/data").then(async (r) => [r.status, r.ok, (await r.json()).text])),
          [201, true, text],
          "what a script of its gets"
        )
      })
    }
  ),
  behaviour(
    "requests.impossible-answer",
    "An answer with a status that doesn't exist fails the request at once, and the page doesn't wait for ever",
    ["A6"],
    ["Requests.fulfill.test.ts:12"],
    async (t) => {
      await under(
        t,
        { "/": html("Here") },
        ["*/made-up*"],
        async ({ url }) => ({ status: url.endsWith("0") ? 0 : 1000, body: "x" }),
        async (page) => {
          for (const path of ["/made-up0", "/made-up1000"]) {
            const how = await page.evaluate((path: string) =>
              Promise.race([
                fetch(path).then((r) => `got ${r.status}`, () => "failed"),
                new Promise<string>((done) => setTimeout(() => done("still waits"), 4000))
              ]), path)
            t.is(how, "failed", path)
          }
        }
      )
    }
  ),
  behaviour(
    "requests.empty-answer",
    "A rule can answer that there is no content, as a server does to a page that only tells it something",
    ["A6"],
    ["Requests.fulfill.test.ts:12"],
    async (t) => {
      await under(t, { "/": html("Here") }, ["*/tell"], async () => ({ status: 204, body: "" }), async (page) => {
        const how = await page.evaluate(() =>
          Promise.race([
            fetch("/tell", { method: "POST", body: "x" }).then((r) => `got ${r.status}`, () => "failed"),
            new Promise<string>((done) => setTimeout(() => done("still waits"), 4000))
          ])
        )
        t.is(how, "got 204", "how it ended")
      })
    }
  ),
  bodies(
    "requests.bodies",
    "A rule reads exactly what is sent: text, JSON, a form and a small file",
    ["Requests.body.test.ts:28"],
    () => {
      const form = new FormData()
      form.set("field", "body ✓")
      form.set("file", new File(["file ✓"], "note.txt", { type: "text/plain" }))
      return ["body ✓", JSON.stringify({ a: [1, "ä"] }), new URLSearchParams({ q: "a b&c" }), form]
    },
    false
  ),
  bodies(
    "requests.large-bodies",
    "A rule never lets go a large body that it could read only in part",
    ["Requests.body.test.ts:28"],
    () => {
      const line = "0123456789abcdef "
      const form = new FormData()
      form.set("file", new File([line.repeat(100_000), "the end"], "large.txt", { type: "text/plain" }))
      return [
        `${line.repeat(10_000)}the end`,
        `${line.repeat(200_000)}the end`,
        new Blob([line.repeat(100_000), "the end"]),
        form
      ]
    },
    true
  ),
  behaviour(
    "requests.picked-files",
    "A rule that looks for a word in what is sent isn't passed by a picked file that has the word in it",
    ["A6"],
    ["Requests.body.test.ts:28"],
    async (t) => {
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const folder = mkdtempSync(join(tmpdir(), "effect-browser-port-"))
      t.after(() => rmSync(folder, { recursive: true, force: true }))
      writeFileSync(join(folder, "plan.txt"), "the secret plan")
      const site = await t.site({
        "/": html(
          `<form action="/post" method="post" enctype="multipart/form-data"><input type="file" name="file"><button>Upload</button></form>`
        ),
        "/post": "Taken"
      })
      let asked = 0
      await t.open({
        endpoint: chrome.endpoint,
        requests: {
          patterns: ["*/post"],
          decide: async (request) => {
            asked++
            return (await request.body()).includes("secret") ? "block" : "pass"
          }
        }
      }, async ({ page }) => {
        await page.goto(`${site.origin}/`)
        // Neither driver has a word for picking a file, so Chrome is told from beside them.
        const own = chrome.endpoint.replace(/browser\/.*/, `page/${page.id}`)
        const { root } = await tellChrome(own, "DOM.getDocument", { depth: -1 })
        const inputs = (node: any): ReadonlyArray<any> => [
          ...node.nodeName === "INPUT" ? [node] : [],
          ...(node.children ?? []).flatMap(inputs)
        ]
        await tellChrome(own, "DOM.setFileInputFiles", {
          backendNodeId: inputs(root)[0].backendNodeId,
          files: [join(folder, "plan.txt")]
        })
        t.is(await page.evaluate(() => document.querySelector("input")!.files!.length), 1, "the files picked")
        await page.click("Upload").catch(() => {})
        await t.sleep(800)
      })
      t.is(site.bodies.map((body) => body.includes("secret")), [], `what the server got, with ${asked} questions`)
    }
  ),
  behaviour(
    "requests.binary-bodies",
    "A rule sees the bytes of a body that isn't text, or the request is refused",
    ["A6"],
    ["Requests.body.test.ts:28"],
    async (t) => {
      const bytes = [255, 0, 254, 10]
      const send = (page: Page) =>
        page.evaluate(
          (bytes: ReadonlyArray<number>) =>
            fetch("/post", { method: "POST", body: new Uint8Array(bytes) }).then(() => "went", () => "failed"),
          bytes
        )
      const pages = { "/": html("Here"), "/post": "Got it" }
      if (t.library === "old") {
        await under(t, pages, ["*/post"], async () => "pass", async (page, _, site) => {
          t.is([await send(page), site.bodies.length], ["failed", 0])
        })
        return
      }
      await t.on(pages, async (page, browser, site) => {
        const { Browser, Effect } = browser.lib as any
        let read: ReadonlyArray<number> = []
        const sending = Effect.promise(async () => {
          await page.goto(`${site.origin}/`)
          return send(page)
        })
        const rule = (request: any) =>
          Effect.flatMap(request.arrayBuffer, (got: ArrayBuffer) => {
            read = [...new Uint8Array(got)]
            return Browser.pass
          })
        t.is(await browser.run(Browser.onRequest(sending, "*/post", rule), page), "went")
        t.is([read, site.bodies.length], [bytes, 1], "what the rule read, and how many the server got")
      })
    }
  ),
  behaviour(
    "requests.rule-throws",
    "A rule that fails refuses the request, and the page is told",
    ["A6"],
    ["Requests.scope.test.ts:231"],
    async (t) => {
      await under(t, { "/": html("Here"), "/no/order": "Taken" }, ["*/no/*"], async () => {
        throw new Error("the rule broke")
      }, async (page, _, site) => {
        // The old library gives its browser up then, so the page tells the server how it went.
        await page.evaluate(() =>
          void fetch("/no/order", { method: "POST", body: "private" }).then(() => "went", () => "failed").then((how) =>
            fetch(`/how/${how}`)
          )
        )
        await t.until(() => site.seen.some((one) => one.includes("/how/")), "it ended")
        t.ok(site.seen.includes("GET /how/failed"), "it failed")
        t.is(leaked(site), [], "what got through")
      })
    }
  ),
  behaviour(
    "requests.rule-hangs",
    "A rule that never answers holds back its own request only",
    ["A6"],
    ["Requests.scope.test.ts:231", "Requests.scope.test.ts:389"],
    async (t) => {
      await under(
        t,
        { "/": html("Here"), "/no/order": "Taken", "/yes/look": "Seen" },
        ["*/no/*", "*/yes/*"],
        ({ url }) => url.includes("/no/") ? new Promise(() => {}) : Promise.resolve("pass"),
        async (page, browser, site) => {
          await page.evaluate(() => {
            for (let i = 0; i < 4; i++) void fetch("/no/order", { method: "POST", body: "private" }).catch(() => {})
          })
          t.is(await post(page, "/yes/look"), "went", "another request")
          await page.goto(`${site.origin}/?again`)
          const other = await browser.newPage(`${site.origin}/`)
          t.is(await post(other, "/yes/look"), "went", "a request of another tab")
          await t.sleep(500)
          t.is(leaked(site), [], "what got through")
        }
      )
    }
  ),
  ...(["fetch", "beacon", "service worker"] as const).map((way) =>
    behaviour(
      `requests.rule-ends${way === "fetch" ? "" : `-${way.replace(" ", "-")}`}`,
      `What a rule hasn't decided on when the program ends never gets to the server (${way})`,
      ["A6"],
      ["Requests.retirement.test.ts:18", "Requests.retirement.test.ts:183", "Requests.scope.test.ts:389"],
      async (t) => {
        const chrome = await startChrome(t.chrome)
        t.after(chrome.close)
        const site = await t.site({ "/": html("Here"), "/no/order": "Taken", ...workers })
        const asked = later()
        await t.open({
          endpoint: chrome.endpoint,
          requests: {
            patterns: ["*/no/*"],
            decide: () => {
              asked.go()
              return new Promise(() => {})
            }
          }
        }, async ({ page }) => {
          await page.goto(`${site.origin}/`)
          if (way === "service worker") {
            await start(page, "service")
            postFrom(page, "service", "/no/order").catch(() => {})
          } else {
            await page.evaluate((isBeacon: boolean) => {
              if (isBeacon) navigator.sendBeacon("/no/order", "private")
              else void fetch("/no/order", { method: "POST", body: "private" }).catch(() => {})
            }, way === "beacon")
          }
          await asked.done
        })
        await t.sleep(1000)
        t.is(leaked(site), [], "what got through")
      }
    )
  ),
  behaviour(
    "requests.answer-too-late",
    "A request that the page gave up, or left behind, or that its tab closed on, doesn't upset the rules",
    ["A6"],
    ["Requests.scope.test.ts:590", "Requests.scope.test.ts:648"],
    async (t) => {
      let release = later()
      let asked = later()
      await under(t, { "/": html("Here"), "/yes/held": "Held", "/yes/next": "Next" }, ["*/yes/*"], async ({ url }) => {
        if (url.endsWith("/held")) {
          const { done } = release
          asked.go()
          await done
        }
        return "pass"
      }, async (page, browser, site) => {
        for (const ending of ["abort", "leave", "close"]) {
          release = later()
          asked = later()
          const tab = ending === "close" ? await browser.newPage(`${site.origin}/`) : page
          await tab.evaluate(() => {
            const all = window as any
            all.giving = new AbortController()
            void fetch("/yes/held", { signal: all.giving.signal }).catch(() => {})
          })
          await asked.done
          if (ending === "abort") await tab.evaluate(() => (window as any).giving.abort())
          else if (ending === "leave") await tab.goto(`${site.origin}/?next`)
          else await tab.close()
          release.go()
          t.is(await post(page, "/yes/next"), "went", `a request after one ended by "${ending}"`)
        }
      })
    }
  ),
  behaviour(
    "requests.burst",
    "Of many requests at once each is judged once, and each arrives",
    ["A6"],
    ["Requests.scope.test.ts:539"],
    async (t) => {
      const asked: Array<string> = []
      await under(t, { "/": html("Here"), "/burst": "Taken" }, ["*/burst*"], async ({ url }) => {
        asked.push(url)
        await sleep(Math.random() * 20)
        return "pass"
      }, async (page, _, site) => {
        const all = await page.evaluate(() =>
          Promise.all(Array.from({ length: 150 }, (_, i) => fetch(`/burst?${i}`).then((r) => r.ok, () => false)))
        )
        t.is(all.filter(Boolean).length, 150, "how many went well")
        t.is(new Set(site.seen.filter((one) => one.includes("/burst"))).size, 150, "how many the server got")
        t.is([asked.length, new Set(asked).size], [150, 150], "how many were judged")
      })
    }
  ),
  behaviour(
    "requests.asking-other-sites",
    "A rule that lets everything pass doesn't let a page do to another site what that site forbids",
    ["A6"],
    ["Requests.scope.test.ts:135"],
    async (t) => {
      const api = (allows: boolean): Served => ({ method }, response) =>
        void response.writeHead(
          method === "OPTIONS" ? 204 : 200,
          allows
            ? { "access-control-allow-origin": "*", "access-control-allow-methods": "DELETE" }
            : {}
        ).end()
      await under(
        t,
        { "/": html("Here"), "/open": api(true), "/closed": api(false) },
        ["*/open", "*/closed"],
        async () => "pass",
        async (page, _, site) => {
          const remove = (path: string) =>
            page.evaluate(
              (to: string) => fetch(to, { method: "DELETE" }).then(() => "went", () => "failed"),
              `${site.other}${path}`
            )
          t.is(await remove("/open"), "went", "what the site allows")
          t.is(await remove("/closed"), "failed", "what it doesn't")
          t.is(site.seen.filter((one) => one.startsWith("DELETE")), ["DELETE /open"], "what the server was made to do")
        }
      )
    }
  ),
  behaviour(
    "requests.address-with-password",
    // It matters which runtime this runs in: Bun makes a `Request` of such an address, and Node throws.
    "Under a rule that lets it pass, an address with a user and a password in it still opens",
    ["A6"],
    ["Requests.scope.test.ts:135"],
    async (t) => {
      await under(
        t,
        {
          "/": html("Here"),
          "/private": ({ headers }, response) => {
            if (headers.authorization === undefined) {
              response.writeHead(401, { "www-authenticate": `Basic realm="x"` })
                .end("Who?")
            } else {response.writeHead(200, { "content-type": "text/html" }).end(
                html("Welcome", "Welcome")
              )}
          }
        },
        ["*/private"],
        async () => "pass",
        async (page, _, site) => {
          await page.goto(`${site.origin.replace("//", "//ada:pw@")}/private`)
          t.is(await page.title(), "Welcome", "where it is")
        }
      )
    },
    { limit: 15_000 }
  ),
  behaviour(
    "requests.no-rules-possible",
    "Where the browser can't hold requests back, the program fails rather than go on without its rules",
    ["A6"],
    ["Requests.fulfill.test.ts:77", "Requests.fulfill.test.ts:41"],
    async (t) => {
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const between = await meddler(chrome.endpoint)
      t.after(between.close)
      between.decide = ({ method, what }) =>
        what === "command" && method === "Fetch.enable" ? { refuse: "Not here" } : undefined
      const { requests } = rules()
      const site = await t.site({ "/": html("Here"), "/no/order": "Taken" })
      await t.open({ endpoint: between.endpoint, requests: requests! }, async ({ page }) => {
        await page.goto(`${site.origin}/`)
        await post(page, "/no/order")
      }).catch((error) => t.ok(error.name === "Failure", String(error)))
      t.is(leaked(site), [], "what got through")
    }
  ),
  behaviour(
    "requests.told",
    "The program hears of a request that was refused",
    ["A6"],
    ["Requests.test.ts:8", "Requests.scope.test.ts:135"],
    async (t) => {
      const { requests } = rules()
      await t.on({ "/": html("Here") }, async (page, browser) => {
        const told: Array<any> = []
        if (t.library === "new") {
          const { Effect, Page, Stream } = browser.lib
          void browser.run(Stream.runForEach(Page.events, (event: any) => Effect.sync(() => told.push(event))), page)
            .catch(() => {})
          await t.sleep(100)
        }
        t.is(await post(page, "/no/order"), "failed", "the request")
        const isThere = async () => {
          if (t.library === "old") {
            const events: ReadonlyArray<any> = await browser.run(browser.raw.recentEvents)
            return events.some(({ _tag, url }) => _tag === "RequestRefused" && url.endsWith("/no/order"))
          }
          const asked = told.find(({ _tag, url }) => _tag === "Requested" && String(url).endsWith("/no/order"))
          return told.some(({ _tag, request }) => _tag === "RequestFailed" && request === asked?.request)
        }
        await t.until(isThere, "the program hears of it", 3000)
      }, { requests: requests! })
    }
  ),
  behaviour(
    "requests.cookie",
    "The program can tell whether a site has set a cookie, though the page's scripts can't",
    ["A6"],
    ["Requests.test.ts:8"],
    async (t) => {
      await t.on({
        "/": (_, response) =>
          void response.writeHead(200, { "content-type": "text/html", "set-cookie": "sessionid=x; Path=/; HttpOnly" })
            .end("Here")
      }, async (page, browser, site) => {
        const has = async (name: string) => {
          if (t.library === "old") return browser.run(browser.raw.hasCookie({ name, url: site.origin }))
          const { cookies } = await browser.run(browser.lib["Page"].send("Storage.getCookies"), page)
          return cookies.some((cookie: any) => cookie.name === name)
        }
        t.is([await has("sessionid"), await has("other")], [true, false], "the cookies")
        t.is(await page.evaluate(() => document.cookie), "", "what the page's scripts see")
      })
    }
  ),
  behaviour(
    "requests.two-programs",
    "A program's rules leave alone what another program on the same Chrome does in a browser context of its own",
    ["A6"],
    ["Requests.scope.test.ts:67", "Requests.scope.test.ts:539", "Requests.fulfill.test.ts:118"],
    async (t) => {
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const { requests } = rules()
      const site = await t.site({ "/": html("Here"), "/no/order": "Taken", "/no/its": html("Its") })
      await t.open({ endpoint: chrome.endpoint, requests: requests! }, async ({ page }) => {
        await page.goto(`${site.origin}/`)
        t.is(await post(page, "/no/order"), "failed", "the program's own request")
        const { browserContextId } = await tellChrome(chrome.endpoint, "Target.createBrowserContext")
        await tellChrome(chrome.endpoint, "Target.createTarget", { url: `${site.origin}/no/its`, browserContextId })
        await t.until(() => site.seen.includes("GET /no/its"), "the other program's page loads", 5000)
      })
    }
  ),
  left(
    "requests.one-failure-ends-all",
    "Once a rule has failed, nothing further gets past the rules, and the browser counts as lost",
    ["A6"],
    ["Requests.scope.test.ts:231", "Requests.scope.test.ts:704", "Requests.scope.test.ts:389"],
    "Only the old library gives up a browser whose rule failed. In both the request itself is refused, which is `requests.rule-throws`."
  ),
  behaviour(
    "requests.setup-in-time",
    "A program can give up on rules that Chrome never confirms, and end",
    ["A6"],
    ["Requests.fulfill.test.ts:41"],
    async (t) => {
      const chrome = await startChrome(t.chrome)
      t.after(chrome.close)
      const between = await meddler(chrome.endpoint)
      t.after(between.close)
      const mute = () => {
        between.decide = ({ method, what }) => what === "command" && method === "Fetch.enable" ? "lose" : undefined
      }
      const how = (what: Promise<unknown>) =>
        Promise.race([what.then(() => "went on", () => "failed"), t.sleep(12_000).then(() => "still waits")])
      if (t.library === "old") {
        mute()
        const requests = { patterns: ["*/no/*"], timeout: "1 second", decide: () => undefined }
        return t.is(await how(t.open({ endpoint: between.endpoint, old: { requests } }, async () => {})), "failed")
      }
      await t.open({ endpoint: between.endpoint }, async (browser) => {
        const { Browser, Effect } = browser.lib as any
        mute()
        const program = Browser.onRequest(Effect.void, "*/no/*", Browser.block)
        t.is(await how(browser.run(Effect.timeout(program, "1 second"), browser.page)), "failed")
      }).catch((error) => {
        // How it ends after that is point 32.
        if (error?.name !== "Failure") throw error
      })
    }
  )
] satisfies ReadonlyArray<Behaviour>
