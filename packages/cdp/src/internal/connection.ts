/** One connection to Chrome: what goes out, what comes in, and how it ends. */
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { constTrue } from "effect/Function"
import * as Socket from "effect/socket/Socket"
import { lost } from "./failures.ts"
import { textOf } from "./frames.ts"
import { makeOutbox } from "./outbox.ts"
import { Traffic } from "./session.ts"
import { makeSessions } from "./sessions.ts"
import { speaking } from "./speaking.ts"

/** Speaks Chrome's protocol over the socket at hand until the scope closes, and gives the session at its other end. */
export const connect = /*#__PURE__*/ Effect.gen(function*() {
  const socket = yield* Socket.Socket
  const { pull } = yield* Effect.mapError(socket.reader, lost)
  const outbox = yield* makeOutbox(yield* socket.writer)
  const traffic = yield* Traffic
  const sessions = makeSessions((message) => {
    traffic?.(">", message)
    outbox.send(message)
  })
  const reading = yield* Effect.whileLoop({
    while: constTrue,
    body: () => pull,
    step: (messages) => {
      for (const message of messages) {
        const text = textOf(message)
        traffic?.("<", text)
        sessions.hear(text)
      }
    }
  }).pipe(
    Effect.onError((cause) => Effect.sync(() => sessions.end(sessions.root, lost(Cause.squash(cause))))),
    Effect.ignoreCause,
    Effect.forkScoped
  )
  // What finalizers sent goes out before the connection closes, if there still is one. A silent one may take nothing any more.
  yield* Effect.addFinalizer(() =>
    Effect.timeoutOption(Effect.raceFirst(outbox.end, Fiber.await(reading)), "3 seconds")
  )
  return speaking(sessions, sessions.root, yield* Effect.scope)
})
