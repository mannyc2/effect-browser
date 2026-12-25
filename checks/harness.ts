/** Runs checks in browsers of their own, several at a time. A check gives nothing if all is well, or says what is wrong. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Cause, Effect, Exit, Layer, Random, Schema } from "effect"
import { Browser, Page } from "effect-browser"
import { Base64 } from "effect/encoding"
import { FetchHttpClient, HttpServerResponse } from "effect/http"
import { ChildProcess } from "effect/process"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { availableParallelism, tmpdir } from "node:os"
import { join } from "node:path"
import { web } from "./web.ts"

/** Where these checks and their browsers write what they need for a while. In the end, nothing may be left there. */
const temporary = mkdtempSync(join(tmpdir(), "checks-")) // short, as the path of Chrome's socket has a limit
process.env["TMPDIR"] = process.env["MAC_CHROMIUM_TMPDIR"] = temporary

export const is = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b) ? undefined : `got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`
export const at = (url: string) => <A, E, R>(program: Effect.Effect<A, E, R>) => Effect.andThen(Page.goto(url), program)
/** A browser for one part of a check, beside the one that the check has and away from the made-up web. */
export const another = Chromium.layer.pipe(Layer.provide(NodeServices.layer))
/** The usual Chromium, with one more flag. */
export const flagged = (flag: string) =>
  Chromium.headless.pipe(
    Effect.map(({ args, command }) => Chromium.layerCommand(ChildProcess.make(command, [...args, flag]))),
    Layer.unwrap,
    Layer.provide(NodeServices.layer)
  )
/** A Chromium that listens at a port, and a way there for a second program. */
export const attached = Effect.gen(function*() {
  const port = yield* Random.nextIntBetween(20_000, 50_000)
  const own = Browser.layerUrl(`http://127.0.0.1:${port}`).pipe(Layer.provide(FetchHttpClient.layer))
  return { layer: flagged(`--remote-debugging-port=${port}`), own, port }
})
export type Check = Effect.Effect<string | undefined, unknown, Page.Page | Browser.Browser>

export const html = (title: string, body: string) =>
  HttpServerResponse.html(`<!doctype html><meta charset="utf-8"><title>${title}</title><body>${body}</body>`)
/** Pages of one check, over the made-up web. */
export const pages = (all: Record<string, HttpServerResponse.HttpServerResponse>, seen: Array<string> = []) =>
  Browser.onRequest("*", (request) =>
    Effect.suspend(() => {
      seen.push(request.url.replace(/^https:\/\//, ""))
      return Effect.succeed(all[request.url.replace(/^https:\/\//, "")] ?? HttpServerResponse.empty({ status: 404 }))
    }))

/** The size of a picture, and what is in the middle of it, as a page decodes it: `200x100 red`. */
export const inWords = ({ data }: Page.Screenshot) =>
  Page.evaluate(
    Schema.String,
    async (base64) => {
      const all = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]))
      const context = new OffscreenCanvas(1, 1).getContext("2d")!
      context.drawImage(all, -Math.floor(all.width / 2), -Math.floor(all.height / 2))
      const is = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((part) => part > 127 ? 1 : 0).join("")
      const names: Record<string, string> = {
        "000": "black",
        "100": "red",
        "010": "green",
        "001": "blue",
        "111": "white"
      }
      return `${all.width}x${all.height} ${names[is] ?? is}`
    },
    Base64.encode(data)
  )

/** Each browser is several processes, so half as many as there are cores. `AT_ONCE=1` is for a computer with other work. */
const few = Number(process.env["AT_ONCE"] ?? Math.max(2, Math.min(5, Math.floor(availableParallelism() / 2))))
/** What a check waits for has a limit only so that a mistake ends: a slow machine takes ten times as long as a fast one. */
export const runAll = async (
  checks: Record<string, Check>,
  { limit = "60 seconds", around = web, at = few }: { limit?: `${number} seconds`; around?: typeof web; at?: number } =
    {}
) => {
  const chosen = process.argv.slice(2)
  const all = Object.entries(checks).filter(([name]) =>
    chosen.length === 0 || chosen.some((part) => name.includes(part))
  )
  const results = await Effect.runPromise(
    Effect.forEach(all, ([name, check]) =>
      check.pipe(
        around,
        Effect.timeout(limit),
        Effect.provide(Chromium.layer),
        Effect.provide(NodeServices.layer),
        Effect.exit,
        Effect.timed,
        Effect.map(([took, exit]) => {
          const problem = Exit.isSuccess(exit)
            ? exit.value
            : Cause.pretty(exit.cause).split("\n").slice(0, 6).join("\n      ")
          console.log(
            `${problem === undefined ? "ok  " : "FAIL"} ${name} (${
              Math.round(Number.parseInt(String(took)) / 1e6)
            } ms)${problem === undefined ? "" : `\n      ${problem}`}`
          )
          return problem === undefined
        })
      ), { concurrency: at })
  )
  const left = readdirSync(temporary)
  rmSync(temporary, { recursive: true, force: true })
  if (left.length > 0) console.log(`FAIL left behind: ${left.join(", ")}`)
  console.log(`${results.filter(Boolean).length} of ${results.length}`)
  if (results.includes(false) || left.length > 0) process.exitCode = 1
}
