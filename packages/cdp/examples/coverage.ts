/** Which code a page uses, and a trace of how it loads. */
import { Cdp, Profiler, Tracing } from "@effect-browser/cdp"
import { Effect, FileSystem, Queue, Stream } from "effect"

/** For each script with an address, how much of its text ran while something went on, from 0 to 1. */
export const coverage = Effect.fnUntraced(function*<A, E, R>(during: Effect.Effect<A, E, R>) {
  yield* Profiler.enable()
  yield* Profiler.startPreciseCoverage({ callCount: false, detailed: true })
  yield* during
  const { result } = yield* Profiler.takePreciseCoverage()
  return new Map(
    result.filter(({ url }) => url !== "").map(({ functions, url }) => {
      const ranges = functions.flatMap(({ ranges }) => ranges)
      const whole = Math.max(...ranges.map(({ endOffset }) => endOffset))
      const ran = new Uint8Array(whole)
      // An inner range comes after the one around it, and corrects it.
      for (const { count, endOffset, startOffset } of ranges) ran.fill(count > 0 ? 1 : 0, startOffset, endOffset)
      return [url, ran.reduce((sum, one) => sum + one, 0) / whole] as const
    })
  )
}, Effect.scoped)

/** Writes a trace of what goes on into a file for the Performance panel. It runs on the session of the browser. */
export const trace = Effect.fnUntraced(function*<A, E, R>(path: string, during: Effect.Effect<A, E, R>) {
  const fs = yield* FileSystem.FileSystem
  const complete = yield* Cdp.subscribe(Tracing.tracingComplete)
  yield* Tracing.start({ transferMode: "ReturnAsStream", traceConfig: { includedCategories: ["devtools.timeline"] } })
  yield* during
  yield* Tracing.end()
  const { stream } = yield* Queue.take(complete)
  if (stream !== undefined) yield* Stream.run(Cdp.read(stream), fs.sink(path))
}, Effect.scoped)
