/** A program for `lost.ts` to kill. It writes the number of its Chromium's process, and goes on for ever. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Console, Effect } from "effect"
import { Browser } from "effect-browser"

await Effect.runPromise(
  Browser.send("SystemInfo.getProcessInfo").pipe(
    Effect.flatMap(({ processInfo }) => Console.log(processInfo.find(({ type }) => type === "browser")?.id)),
    Effect.andThen(Effect.never),
    Effect.provide(Chromium.layer),
    Effect.provide(NodeServices.layer)
  )
)
