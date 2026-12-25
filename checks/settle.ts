/** How long real pages take to settle, and whether anything of them was still missing then. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Clock, Effect, Schema } from "effect"
import { Outline, Page } from "effect-browser"
const all = [
  "https://en.wikipedia.org/wiki/Main_Page",
  "https://news.ycombinator.com/",
  "https://github.com/Effect-TS/effect",
  "https://www.saucedemo.com/",
  "https://coinmarketcap.com/",
  "https://www.bbc.com/news",
  "https://www.theguardian.com/international",
  "https://stackoverflow.com/questions",
  "https://www.npmjs.com/package/effect",
  "https://demo.playwright.dev/todomvc/",
  "https://www.booking.com/",
  "https://www.reddit.com/r/programming/",
  "https://www.nasa.gov/",
  "https://react.dev/",
  "https://openai.com/",
  "https://www.apple.com/"
]
const only = process.argv.slice(2)
const measure = (url: string) =>
  Effect.gen(function*() {
    const from = yield* Clock.currentTimeMillis
    const since = Effect.map(Clock.currentTimeMillis, (now) => now - from)
    yield* Page.goto(url).pipe(Effect.provideService(Page.Ready, Effect.void))
    const answered = yield* since
    yield* Page.settled
    const settled = yield* since
    const read = Effect.map(
      Page.outline,
      (outline) => ({ text: Outline.text(outline), words: Outline.format(outline, { maxLength: Infinity }) })
    )
    const then = yield* read
    yield* Effect.sleep("4 seconds")
    const later = yield* read
    const lines = new Set(then.text.split("\n"))
    const missing = later.text.split("\n").filter((line) => line.length > 3 && !lines.has(line))
    const size = yield* Page.evaluate(Schema.Any, () => `${innerWidth}×${innerHeight}`)
    return `${url.replace(/^https:\/\/(www\.)?/, "").slice(0, 34).padEnd(35)} answered ${
      String(answered).padStart(5)
    }  settled ${String(settled).padStart(5)}  text ${String(then.text.length).padStart(6)} → ${
      String(later.text.length).padStart(6)
    }  new lines ${String(missing.length).padStart(3)}  ${size} ${
      missing.slice(0, 2).map((line) => JSON.stringify(line.slice(0, 40))).join(" ")
    }`
  }).pipe(
    Effect.provide(Chromium.layer),
    Effect.timeout("25 seconds"),
    Effect.catchCause((cause) => Effect.succeed(`${url} ${String(cause).slice(0, 160)}`)),
    Effect.flatMap((line) => Effect.sync(() => console.log(line)))
  )
await Effect.runPromise(
  Effect.forEach(all.filter((url) => !only.length || only.some((part) => url.includes(part))), measure, {
    concurrency: 6
  }).pipe(Effect.provide(NodeServices.layer))
)
