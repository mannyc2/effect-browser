/** Real servers on this computer, away from the made-up web, where a request ends up that no rule keeps back. */
import { Effect } from "effect"
import { Browser, Locator, Page, type PageError } from "effect-browser"
import { HttpServerResponse } from "effect/http"
import { once } from "node:events"
import { createServer, type OutgoingHttpHeaders } from "node:http"
import type { AddressInfo } from "node:net"

/** Serves these files, and "7" for the rest. `seen` is all that has come there. */
export const serving = Effect.fnUntraced(
  function*(files: Record<string, string>, headersOf: (path: string) => OutgoingHttpHeaders = () => ({})) {
    const seen: Array<string> = []
    const server = createServer(({ method, url: path = "" }, answer) => {
      seen.push(`${method} ${path}`)
      const type = path.endsWith(".js") ? "text/javascript" : "text/html"
      answer.writeHead(200, { "content-type": type, "cache-control": "no-store", ...headersOf(path) })
        .end(files[path] ?? "7")
    })
    yield* Effect.acquireRelease(
      Effect.promise(() => once(server.listen(0, "127.0.0.1"), "listening")),
      () => Effect.sync(() => server.close().closeAllConnections())
    )
    const { port } = server.address() as AddressInfo
    return { seen, url: `http://127.0.0.1:${port}` }
  }
)

export const soon = (holds: () => boolean) =>
  Effect.sleep("50 millis").pipe(Effect.repeat({ until: () => holds() }), Effect.timeoutOption("10 seconds"))

const sender = (name: string) =>
  `const on = new BroadcastChannel("on")
  on.onmessage = ({ data }) => data === "go" && fetch("/from?${name}")
  on.postMessage("${name}")`
/**
 * A page with a frame, a frame of another site and workers. Each says when it is there, and sends a request once "Go" is
 * pressed. "Share" starts a shared worker too.
 */
export const senders = serving({
  "/": `<title>Start</title><p id="there"></p>
    <button onclick="go()">Go</button><button onclick="keep.push(new SharedWorker('/shared.js'))">Share</button>
    <script>
      const names = [], on = new BroadcastChannel("on")
      on.onmessage = onmessage = ({ data }) => {
        names.push(data)
        there.textContent = "There: " + names.sort().join(" ")
      }
      const go = () => {
        on.postMessage("go")
        frames[1].postMessage("go", "*")
        fetch("/from?page")
        new Image().src = "/from?image"
        navigator.sendBeacon("/from?beacon")
      }
      const keep = [new Worker("/worker.js")]
      navigator.serviceWorker.register("/service.js")
    </script>
    <iframe src="/frame"></iframe><iframe id="far"></iframe>
    <script>far.src = "http://localhost:" + location.port + "/other"</script>`,
  "/frame": `<script>${sender("frame")}</script>`,
  "/other": `<script>
    onmessage = () => fetch("/from?other")
    parent.postMessage("other", "*")
  </script>`,
  "/worker.js": sender("worker"),
  "/service.js": sender("service"),
  "/shared.js": sender("shared")
})
/** Opens that page and waits until everybody is there. */
export const opened = (url: string) =>
  Page.goto(url).pipe(Effect.andThen(Page.waitFor(Locator.text("There: frame other service worker"))))
export const share = Page.click(Locator.text("Share")).pipe(
  Effect.andThen(Page.waitFor(Locator.text("There: frame other service shared worker")))
)
/** Presses "Go" with a rule around no more than that, and gives who the rule was asked about: `many`, or as many as came. */
export const heldBack = Effect.fnUntraced(
  function*(many: number, go: Effect.Effect<void, PageError.PageError, Page.Page> = Page.click(Locator.text("Go"))) {
    const from: Array<string> = []
    yield* go.pipe(
      Effect.andThen(soon(() => from.length >= many)),
      Browser.onRequest("*/from?*", ({ url }) =>
        Effect.sync(() => {
          from.push(url.replace(/^.*\?/, ""))
          return HttpServerResponse.text("held back")
        }))
    )
    return from.sort()
  }
)
