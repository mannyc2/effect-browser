/** A Node program that waits for a debugger. */
import { Cdp } from "@effect-browser/cdp"
import { NodeServices } from "@effect/platform-node"
import { Effect, FileSystem, Stream } from "effect"
import { ChildProcess } from "effect/process"
import { valueAt } from "../examples/breakpoint.ts"
import { clients } from "./chrome.ts"

const program = `const add = (a, b) => {
  const total = a + b
  return total
}
console.log(add(2, 3))
`
export const breakpointed = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const file = `${yield* fs.makeTempDirectoryScoped()}/add.cjs`
  yield* fs.writeFileString(file, program)
  const node = yield* ChildProcess.make("node", ["--inspect-brk=0", file], { stdin: "ignore" })
  const lines = yield* Stream.toPull(node.stderr.pipe(Stream.decodeText(), Stream.splitLines))
  const [, address] = /ws:\/\/([^/]+)/.exec((yield* lines)[0]) ?? []
  yield* Effect.forkScoped(Effect.ignore(Effect.forever(lines)))
  const { value, printed } = yield* Effect.all({
    value: valueAt("add.cjs", 3, "total").pipe(Effect.provide(Cdp.layerHttp(`http://${address}`))),
    printed: Stream.mkString(Stream.decodeText(node.stdout))
  }, { concurrency: 2 })
  return value === 5 && printed === "5\n" ? undefined : `got ${value}, printed ${printed}`
}).pipe(Effect.scoped, Effect.provide(clients), Effect.provide(NodeServices.layer))
