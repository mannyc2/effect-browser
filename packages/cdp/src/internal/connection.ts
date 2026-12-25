/** One connection to Chrome: what goes out, what comes in, and how it ends. */
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import * as Socket from "effect/socket/Socket"
import { lost } from "./failures.ts"
import { textOf } from "./frames.ts"
import { Traffic } from "./session.ts"
import { makeSessions } from "./sessions.ts"
import { speaking } from "./speaking.ts"

/** Speaks Chrome's protocol over the socket at hand until the scope closes, and gives the session at its other end. */
export const connect = /*#__PURE__*/ Effect.gen(function*() {
  const socket = yield* Socket.Socket
  const { pull } = yield* Effect.mapError(socket.reader, lost)
  const writer = yield* socket.writer
  const traffic = yield* Traffic
  const outbox = yield* Queue.unbounded<string, Cause.Done>()
  const sessions = makeSessions((message) => {
    traffic?.(">", message)
    Queue.offerUnsafe(outbox, message)
  })
  const reading = yield* pull.pipe(
    Effect.flatMap((messages) =>
      Effect.sync(() => {
        for (const message of messages) {
          const text = textOf(message)
          traffic?.("<", text)
          sessions.hear(text)
        }
      })
    ),
    Effect.forever({ disableYield: true }),
    Effect.onError((cause) => Effect.sync(() => sessions.end(sessions.root, lost(Cause.squash(cause))))),
    Effect.ignoreCause,
    Effect.forkScoped
  )
  const writing = yield* Queue.takeAll(outbox).pipe(
    Effect.flatMap(writer.writeAll),
    Effect.forever({ disableYield: true }),
    Effect.ignoreCause,
    Effect.forkScoped
  )
  // What finalizers sent goes out before the connection closes, if there still is one.
  yield* Effect.addFinalizer(() =>
    Effect.andThen(Queue.end(outbox), Effect.raceFirst(Fiber.await(writing), Fiber.await(reading)))
  )
  return speaking(sessions, sessions.root, yield* Effect.scope)
})
