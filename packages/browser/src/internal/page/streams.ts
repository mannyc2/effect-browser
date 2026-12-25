/** Streams that go on for as long as a page does. */
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"

/** The next element, however long it takes. */
export const next = <A, E, R>(stream: Stream.Stream<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.flatMap(Stream.runHead(stream), Option.match({ onNone: () => Effect.never, onSome: Effect.succeed }))
