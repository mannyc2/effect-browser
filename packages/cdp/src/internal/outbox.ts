/** What goes out. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { constVoid } from "effect/Function"
import type * as Socket from "effect/socket/Socket"

/**
 * Writes messages in the order they are given. One goes out in the moment it is given, unless the socket still takes its time
 * over those before, and by a plain function, so that a finalizer or the reader can send too. A `Queue` between would wait for
 * the next turn of the event loop, which is most of the time that a small command takes.
 */
export const makeOutbox = Effect.fnUntraced(function*(writer: Socket.Writer) {
  let messages: Array<string> = []
  let wake = constVoid
  let isOver = false
  const more = Effect.callback<void>((resume) => {
    wake = () => {
      wake = constVoid
      resume(Effect.void)
    }
  })
  const writing = yield* Effect.whileLoop({
    while: () => !isOver || Array.isArrayNonEmpty(messages),
    body: () => {
      const next = messages
      messages = []
      return Array.isArrayNonEmpty(next) ? writer.writeAll(next) : more
    },
    step: constVoid
  }).pipe(Effect.forkScoped({ startImmediately: true }))
  return {
    send: (message: string) => {
      messages.push(message)
      wake()
    },
    /** Waits until everything has gone out. */
    end: Effect.suspend(() => {
      isOver = true
      wake()
      return Fiber.await(writing)
    })
  }
})
