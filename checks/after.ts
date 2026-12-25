/** What an agent waits after each act on a page that is loaded: with the rule of now, and with the one before. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Clock, Effect, Schema } from "effect"
import { Page } from "effect-browser"
const urls = [
  "https://coinmarketcap.com/",
  "https://www.theguardian.com/international",
  "https://www.booking.com/",
  "https://edition.cnn.com/",
  "https://finance.yahoo.com/",
  "https://en.wikipedia.org/wiki/Main_Page"
]
const before = async () => {
  let at = performance.now()
  const o = new MutationObserver(() => {
    at = performance.now()
  })
  o.observe(document, { subtree: true, childList: true, characterData: true, attributes: true })
  const from = performance.now()
  while (performance.now() - at < 500 && performance.now() - from < 5000) await new Promise((r) => setTimeout(r, 30))
  o.disconnect()
  return Math.round(performance.now() - from)
}
const measure = (url: string) =>
  Effect.gen(function*() {
    yield* Page.goto(url)
    yield* Effect.sleep("3 seconds")
    const now: Array<number> = [], old: Array<number> = []
    for (let i = 0; i < 3; i++) {
      const from = yield* Clock.currentTimeMillis
      yield* Page.settled
      now.push((yield* Clock.currentTimeMillis) - from)
      old.push((yield* Page.evaluate(Schema.Any, before)) as number)
    }
    return `${url.replace(/^https:\/\/(www\.)?/, "").padEnd(32)} now ${now.join(", ").padEnd(18)} before ${
      old.join(", ")
    }`
  }).pipe(
    Effect.provide(Chromium.layer),
    Effect.timeout("45 seconds"),
    Effect.catchCause((cause) => Effect.succeed(`${url} ${String(cause).slice(0, 160)}`)),
    Effect.flatMap((line) => Effect.sync(() => console.log(line)))
  )
await Effect.runPromise(Effect.forEach(urls, measure, { concurrency: 6 }).pipe(Effect.provide(NodeServices.layer)))
