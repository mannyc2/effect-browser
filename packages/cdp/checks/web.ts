/** The pages that the checks visit, on two sites: `localhost` and `127.0.0.1`. */
import { NodeHttpServer } from "@effect/platform-node"
import { Context, Effect, Layer } from "effect"
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http"
import { createServer } from "node:http"

export class Web extends Context.Service<Web, {
  readonly here: string
  readonly elsewhere: string
  readonly asked: ReadonlyArray<string>
}>()("checks/Web") {}

const html = (title: string, body: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title>${body}`
const js = (text: string) => HttpServerResponse.text(text, { contentType: "text/javascript" })
/** Says whether it was set up before this, its first line. */
const early = (who: string) => `fetch("/early/${who}/" + (globalThis.isEarly === true) + ".json", { method: "POST" })`
const pages = (elsewhere: string): Record<string, string | HttpServerResponse.HttpServerResponse> => ({
  "/favicon.ico": HttpServerResponse.empty(),
  "/": html("Home", `<h1>Home</h1><script src="/app.js"></script>`),
  "/deep": html(
    "Deep",
    `<iframe src="${elsewhere}/frame"></iframe><script>new Worker("/worker.js").onmessage = () => { document.title = "Done" }</script>`
  ),
  "/frame": html("Frame", `<script>fetch("/frame.json")</script>`),
  "/worker.js": js(`fetch("/worker.json").then(() => new Worker("/inner.js").onmessage = () => postMessage(1))`),
  "/inner.js": js(`fetch("/inner.json").then(() => postMessage(1))`),
  "/app.js": js(`function used() { return 1 }\nfunction unused() { return "a longer text that never runs" }\nused()`),
  "/service": html(
    "Service",
    `<script>navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then(() => document.title = "Done")</script>`
  ),
  "/sw.js": js(`fetch("/service.json"); addEventListener("fetch", () => {})`),
  "/kinds": html(
    "Kinds",
    `<script>${early("tab")}
    new Worker("/early-worker.js")
    new SharedWorker("/early-shared.js")
    navigator.serviceWorker.register("/early-service.js")
    const popups = [["/early-popup"], ["/early-stranger", "", "noopener"]]
    addEventListener("click", () => open(...popups.pop()))
    </script><iframe src="${elsewhere}/early-frame"></iframe>`
  ),
  "/early-worker.js": js(`${early("worker")}; new Worker("/early-inner.js")`),
  "/early-inner.js": js(early("inner worker")),
  "/early-shared.js": js(early("shared worker")),
  "/early-service.js": js(early("service worker")),
  "/early-frame": html("Frame", `<script>${early("frame")}; new Worker("/early-far.js")</script>`),
  "/early-far.js": js(early("worker of the frame")),
  "/early-popup": html("Popup", `<script>${early("popup")}</script>`),
  "/early-stranger": html("Stranger", `<script>${early("popup without an opener")}</script>`),
  "/moved": HttpServerResponse.redirect("/")
})

export const web = Layer.effect(
  Web,
  Effect.gen(function*() {
    const server = yield* HttpServer.HttpServer
    const port = server.address._tag === "UnixPathAddress" ? 0 : server.address.port
    const [here, elsewhere] = [`http://localhost:${port}`, `http://127.0.0.1:${port}`]
    const asked: Array<string> = []
    const all = pages(elsewhere)
    yield* server.serve(Effect.gen(function*() {
      const { url } = yield* HttpServerRequest.HttpServerRequest
      if (url !== "/favicon.ico") asked.push(url)
      const page = all[url] ?? (url.endsWith(".json") ? "{}" : HttpServerResponse.empty({ status: 404 }))
      return typeof page === "string" ? HttpServerResponse.html(page) : page
    }))
    return { here, elsewhere, asked }
  })
).pipe(Layer.provide(NodeHttpServer.layer(createServer, { port: 0, host: "0.0.0.0" })))
