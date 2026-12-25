/** Prints a page into a file, piece by piece, so that a long one is never in memory as a whole. */
import { Cdp, Page } from "@effect-browser/cdp"
import { Effect, FileSystem, Stream } from "effect"

export const pdf = Effect.fnUntraced(function*(path: string) {
  const fs = yield* FileSystem.FileSystem
  const { stream } = yield* Page.printToPDF({ transferMode: "ReturnAsStream", printBackground: true })
  if (stream !== undefined) yield* Stream.run(Cdp.read(stream), fs.sink(path))
})
