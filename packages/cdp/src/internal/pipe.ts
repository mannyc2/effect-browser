/** Chrome's `--remote-debugging-pipe`: it reads its file descriptor 3 and writes 4, with a zero after each message. */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Queue from "effect/Queue"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { textOf } from "./frames.ts"

const readFailed = (cause: unknown) => new Socket.SocketError({ reason: new Socket.SocketReadError({ cause }) })
const encoder = /*#__PURE__*/ new TextEncoder()
const framed = (message: string | Uint8Array) => encoder.encode(`${textOf(message)}\0`)

/** The messages in what comes from the pipe. A long one comes in many pieces, which are put together once. */
const messages = <E>(bytes: Stream.Stream<Uint8Array, E>) =>
  bytes.pipe(
    Stream.decodeText(),
    Stream.mapAccum(() => "", (rest, text) => {
      const [first, ...others] = String.split(text, "\0")
      const parts: Array.NonEmptyArray<string> = [rest + first, ...others]
      return [Array.lastNonEmpty(parts), Array.initNonEmpty(parts)]
    })
  )

/**
 * Starts Chrome, which ends when the scope closes, or when this program is gone, however that ends. Gives its process, and the
 * socket to speak to it. The command needs a `--user-data-dir` of its own.
 */
export const socketPipe = /*#__PURE__*/ Effect.fnUntraced(function*(command: ChildProcess.StandardCommand) {
  const outbox = yield* Queue.unbounded<Uint8Array, Cause.Done>()
  const chrome = yield* ChildProcess.make(command.command, [...command.args, "--remote-debugging-pipe"], {
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    forceKillAfter: "2 seconds",
    ...command.options,
    additionalFds: {
      ...command.options.additionalFds,
      fd3: { type: "input", stream: Stream.fromQueue(outbox) },
      fd4: { type: "output" }
    }
  })
  const socket = Socket.make({
    reader: Effect.map(
      Stream.toPull(messages(chrome.getOutputFd(4))),
      (pull) => ({
        pull: Effect.mapError(pull, (cause) => readFailed(Cause.isDone(cause) ? "Chrome closed its pipe." : cause)),
        upgrade: () => Effect.fail(readFailed("A pipe has no TLS."))
      })
    ),
    writer: Effect.succeed({
      write: (chunk) =>
        Effect.asVoid(Socket.isCloseEvent(chunk) ? Queue.end(outbox) : Queue.offer(outbox, framed(chunk))),
      writeAll: (chunks) => Effect.asVoid(Queue.offerAll(outbox, Array.map(chunks, framed)))
    })
  })
  return { chrome, socket }
})
