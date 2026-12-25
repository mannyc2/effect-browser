/** Runs checks in browsers of their own, several at a time. A check gives nothing if all is well, or says what is wrong. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Cause, Effect, Exit, Layer } from "effect"
import { Browser, Page } from "effect-browser"
import { HttpServerResponse } from "effect/http"
import { availableParallelism } from "node:os"
import { web } from "./web.ts"

export const is = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b) ? undefined : `got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`
export const at = (url: string) => <A, E, R>(program: Effect.Effect<A, E, R>) => Effect.andThen(Page.goto(url), program)
/** A browser for one part of a check, beside the one that the check has and away from the made-up web. */
export const another = Chromium.layer.pipe(Layer.provide(NodeServices.layer))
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

/** Each browser is several processes, so half as many as there are cores. */
const few = Math.max(2, Math.min(5, Math.floor(availableParallelism() / 2)))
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
  console.log(`${results.filter(Boolean).length} of ${results.length}`)
  if (results.includes(false)) process.exitCode = 1
}
