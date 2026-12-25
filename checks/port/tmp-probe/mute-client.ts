import { Browser } from "effect-browser"
import * as Effect from "effect/Effect"
import { FetchHttpClient } from "effect/http"
const began = Date.now()
const say = (what: string) => console.log(process.argv[2], what, "after", Date.now() - began, "ms")
const program = (Effect.void.pipe(
  Effect.provide(Browser.layerUrl(`ws://127.0.0.1:${process.argv[3]}/devtools/browser/1`)),
  Effect.provide(FetchHttpClient.layer),
  Effect.timeout("3 seconds")
)) as Effect.Effect<void, unknown>
Effect.runPromise(program).then(() => say("connected"), (e) => say("gave up: " + String(e).slice(0, 120)))
process.on("exit", () => say("the program ended"))
