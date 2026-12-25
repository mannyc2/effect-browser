/** What a page has in memory, into a file for the Memory panel of Chrome's DevTools. */
import { Cdp, HeapProfiler } from "@effect-browser/cdp"
import { Effect, FileSystem, Stream } from "effect"

export const heapSnapshot = Effect.fnUntraced(function*(path: string) {
  const fs = yield* FileSystem.FileSystem
  // Chrome tells the snapshot in parts while the command is on its way, and answers it after the last.
  yield* Cdp.during(HeapProfiler.addHeapSnapshotChunk, HeapProfiler.takeHeapSnapshot({ reportProgress: false })).pipe(
    Stream.map(({ chunk }) => chunk),
    Stream.encodeText,
    Stream.run(fs.sink(path))
  )
})
