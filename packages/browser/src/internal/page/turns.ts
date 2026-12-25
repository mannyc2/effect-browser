/** Who acts when. Acts take turns on a page, and one who holds the browser keeps all others from beginning. */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as TxRef from "effect/TxRef"
import type { PageError } from "../../PageError.ts"
import type { Act } from "./actTypes.ts"
import type { Tab } from "./pageTypes.ts"

/** What stands around a program's acts, innermost first. */
export type Hook = (perform: Effect.Effect<void, PageError>, act: Act, page: Tab) => Effect.Effect<void, PageError>
export const Hooks = /*#__PURE__*/ Context.Reference<ReadonlyArray<Hook>>("effect-browser/internal/Hooks", {
  defaultValue: () => []
})

/** The keys that `Page.holding` keeps down. */
export const Held = /*#__PURE__*/ Context.Reference<ReadonlyArray<string>>("effect-browser/internal/Held", {
  defaultValue: () => []
})

/** The turns this fiber has already, so that a guard's own acts and reads don't wait for the act it judges. */
export const Own = /*#__PURE__*/ Context.Reference<ReadonlySet<unknown>>("effect-browser/internal/Own", {
  defaultValue: () => new Set()
})
export const owning = (...turns: ReadonlyArray<unknown>) => <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.updateService(effect, Own, (own) => new Set([...own, ...turns]))

/** An act of a page, from when it is asked for until it is over. */
interface Turn {
  readonly page: object
  /** The number of acts asked before it. */
  readonly nth: number
  /** Who holds the browser goes first, then the guard of an act that is under way, then everyone else. */
  readonly rank: 0 | 1 | 2
}
interface State {
  /** What the one who holds the browser owns. */
  readonly holder: object | undefined
  readonly asked: ReadonlyArray<Turn>
  readonly underWay: ReadonlyArray<Turn>
}

/** The turns of one page. */
export interface Turns {
  /** Runs an act once those asked before it are over. */
  readonly act: <A, E, R>(whole: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  /** Waits until the acts asked so far are over, but for those that someone keeps from beginning. */
  readonly acted: Effect.Effect<void>
}
/** The turns of a whole browser. */
export interface Gate {
  readonly page: () => Turns
  /**
   * Runs an effect once the acts under way are over, and keeps all but its own from beginning until it ends. An act whose
   * guard does this is set aside meanwhile.
   */
  readonly hold: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
}
export const makeGate: Effect.Effect<Gate> = /*#__PURE__*/ Effect.sync(() => {
  const state = TxRef.makeUnsafe<State>({ holder: undefined, asked: [], underWay: [] })
  let last = 0
  const change = (next: (now: State) => Partial<State>) => TxRef.update(state, (now) => ({ ...now, ...next(now) }))
  /** Waits until this is so, and makes the change at the same moment. */
  const once = (isSo: (now: State) => boolean, next: (now: State) => Partial<State> = () => ({})) =>
    Effect.tx(Effect.andThen(Effect.filterOrElse(TxRef.get(state), isSo, () => Effect.txRetry), change(next)))
  const isFree = ({ holder }: State) => holder === undefined
  /** What this fiber does is part of these. */
  const mine = Effect.zipWith(TxRef.get(state), Own, ({ holder, underWay }, own) => ({
    isHolder: holder !== undefined && own.has(holder),
    acts: Array.filter(underWay, (turn) => own.has(turn))
  }))

  const page = (): Turns => {
    const page = {}
    const isHere = (turn: Turn) => turn.page === page
    const canBegin = (turn: Turn) => ({ asked, holder, underWay }: State): boolean =>
      (holder === undefined || turn.rank > 0) && !Array.some(underWay, isHere) &&
      !Array.some(
        asked,
        (other) => isHere(other) && (other.rank > turn.rank || other.rank === turn.rank && other.nth < turn.nth)
      )
    return {
      act: Effect.fnUntraced(function*<A, E, R>(whole: Effect.Effect<A, E, R>) {
        const { acts, isHolder } = yield* mine
        if (Array.some(acts, isHere)) return yield* whole
        const turn: Turn = { page, nth: last++, rank: isHolder ? 2 : Array.isArrayNonEmpty(acts) ? 1 : 0 }
        return yield* Effect.acquireUseRelease(
          change(({ asked }) => ({ asked: Array.append(asked, turn) })),
          () =>
            Effect.andThen(
              once(canBegin(turn), ({ underWay }) => ({ underWay: Array.append(underWay, turn) })),
              owning(turn)(whole)
            ),
          () =>
            change(({ asked, underWay }) => ({
              asked: Array.filter(asked, (other) => other !== turn),
              underWay: Array.filter(underWay, (other) => other !== turn)
            }))
        )
      }),
      acted: Effect.gen(function*() {
        const { acts } = yield* mine
        if (Array.some(acts, isHere)) return
        const before = last
        yield* once(({ asked, holder, underWay }) =>
          !Array.some(asked, (turn) =>
            isHere(turn) && turn.nth < before &&
            (holder === undefined || turn.rank > 0 || Array.contains(underWay, turn)))
        )
      })
    }
  }

  const hold = Effect.fnUntraced(function*<A, E, R>(effect: Effect.Effect<A, E, R>) {
    const { acts, isHolder } = yield* mine
    if (isHolder) return yield* effect
    const holder = {}
    const alone = Effect.scoped(Effect.gen(function*() {
      yield* Effect.acquireRelease(once(isFree, () => ({ holder })), () => change(() => ({ holder: undefined })), {
        interruptible: true
      })
      yield* once(({ underWay }) => Array.isReadonlyArrayEmpty(underWay))
      return yield* owning(holder)(effect)
    }))
    if (Array.isArrayEmpty(acts)) return yield* alone
    const goOn = ({ underWay }: State) => ({ underWay: Array.union(underWay, acts) })
    yield* change(({ underWay }) => ({ underWay: Array.difference(underWay, acts) }))
    return yield* Effect.exit(alone).pipe(
      Effect.tap(once(isFree, goOn)),
      Effect.onInterrupt(() => change(goOn)),
      Effect.flatten
    )
  })
  return { page, hold }
})
