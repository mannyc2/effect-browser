/** Presentation: a way of performing gives only what nobody set. */
import { assert, it } from "@effect/vitest"
import * as Presentation from "effect-browser/Presentation"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"

it.effect("perform keeps a part of your own, on either side of it", () =>
  Effect.gen(function*() {
    const mine = () => Stream.succeed("mine")
    const withMine = Effect.provideService(Presentation.Typing, mine)
    const isMine = Effect.map(Presentation.Typing, (typing) => typing === mine)
    assert.isFalse(yield* Presentation.perform(isMine))
    assert.isTrue(yield* isMine.pipe(withMine, Presentation.perform))
    assert.isTrue(yield* isMine.pipe(Presentation.perform, withMine))
  }))
