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
  /** What a guard of an act on this page does goes first, then what a guard elsewhere or a holder does, then all else. */
  readonly rank: 0 | 1 | 2
  /** The acts whose guards ask for it, and the holds that it is done in, also one that its own guard has put around it. */
  own: ReadonlySet<unknown>
  /** Its guards let it pass, so nothing sets it aside now. */
  isBeingDone: boolean
}
interface State {
  /** Who asked to have the browser alone. The first one has it, once the acts under way are over. */
  readonly holders: ReadonlyArray<object>
  readonly asked: ReadonlyArray<Turn>
  readonly underWay: ReadonlyArray<Turn>
}

/** Runs what an act does to its page, once that is the act's alone. */
export type Doing = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
/** The turns of one page. */
export interface Turns {
  /**
   * Runs an act once those asked before it are over. What it does once its guards have let it pass goes through `Doing`: a
   * guard may have paused, and others may act since.
   */
  readonly act: <A, E, R>(whole: (doing: Doing) => Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  /**
   * Waits until the acts asked so far are over, but for those that someone keeps from beginning. A guard waits only for what
   * is being done there already: another guard may be reading the page that this one is for.
   */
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

const isAmong = (turns: ReadonlyArray<unknown>, own: ReadonlySet<unknown>) => Array.some(turns, (turn) => own.has(turn))
/** Whether a holder lets a turn go on: one of its own, one under way, and what the guard of one under way does. */
const isLet = (turn: Turn, { holders, underWay }: State): boolean =>
  Array.isReadonlyArrayEmpty(holders) || isAmong(Array.take(holders, 1), turn.own) ||
  Array.contains(underWay, turn) || isAmong(underWay, turn.own)
const isBefore = (a: Turn, b: Turn) => a.rank > b.rank || a.rank === b.rank && a.nth < b.nth
/** Whether a guard of this act waits for a turn itself. Guards on two pages that act on each other's would wait for ever. */
const isWaiting = (turn: Turn, { asked, underWay }: State): boolean =>
  Array.some(asked, (other) => other.own.has(turn) && !Array.contains(underWay, other))
const canBegin = (turn: Turn) => (now: State): boolean => {
  const others = Array.filter(now.asked, (other) => other !== turn && other.page === turn.page && !turn.own.has(other))
  const isInTheWay = (other: Turn) =>
    Array.contains(now.underWay, other)
      ? turn.rank === 0 || !isWaiting(other, now)
      : isLet(other, now) && isBefore(other, turn)
  return isLet(turn, now) && !Array.some(others, isInTheWay)
}

export const makeGate: Effect.Effect<Gate> = /*#__PURE__*/ Effect.sync(() => {
  const state = TxRef.makeUnsafe<State>({ holders: [], asked: [], underWay: [] })
  let last = 0
  const change = (next: (now: State) => Partial<State>) => TxRef.update(state, (now) => ({ ...now, ...next(now) }))
  /** Waits until this is so, and makes the change at the same moment. */
  const once = (isSo: (now: State) => boolean, next: (now: State) => Partial<State> = () => ({})) =>
    Effect.tx(Effect.andThen(Effect.filterOrElse(TxRef.get(state), isSo, () => Effect.txRetry), change(next)))
  const begin = (turn: Turn) => once(canBegin(turn), ({ underWay }) => ({ underWay: Array.append(underWay, turn) }))

  const page = (): Turns => {
    const page = {}
    /** Whether the act that this fiber is part of is one of this page. */
    const isHere = ({ asked }: State, own: ReadonlySet<unknown>) =>
      isAmong(Array.filter(asked, (turn) => turn.page === page), own)
    return {
      act: Effect.fnUntraced(function*<A, E, R>(whole: (doing: Doing) => Effect.Effect<A, E, R>) {
        const own = yield* Own
        const now = yield* TxRef.get(state)
        const rank = isHere(now, own) ? 2 : isAmong([...now.asked, ...now.holders], own) ? 1 : 0
        const turn: Turn = { page, nth: last++, rank, own, isBeingDone: false }
        const again = Effect.gen(function*() {
          if (Array.contains((yield* TxRef.get(state)).underWay, turn)) return
          turn.own = new Set(Array.filter(yield* Own, (one) => one !== turn))
          yield* begin(turn)
        })
        const setBeingDone = (is: boolean) =>
          Effect.sync(() => {
            turn.isBeingDone = is
          })
        const doing: Doing = (effect) =>
          again.pipe(Effect.andThen(setBeingDone(true)), Effect.andThen(effect), Effect.ensuring(setBeingDone(false)))
        return yield* Effect.acquireUseRelease(
          change(({ asked }) => ({ asked: Array.append(asked, turn) })),
          () => Effect.andThen(begin(turn), owning(turn)(whole(doing))),
          () =>
            change(({ asked, underWay }) => ({
              asked: Array.filter(asked, (other) => other !== turn),
              underWay: Array.filter(underWay, (other) => other !== turn)
            }))
        )
      }),
      acted: Effect.gen(function*() {
        const own = yield* Own
        const now = yield* TxRef.get(state)
        if (isHere(now, own)) return
        const isGuards = isAmong(now.asked, own)
        const before = last
        yield* once((now) =>
          !Array.some(
            now.asked,
            (turn) => turn.page === page && turn.nth < before && (isGuards ? turn.isBeingDone : isLet(turn, now))
          )
        )
      })
    }
  }

  const hold = Effect.fnUntraced(function*<A, E, R>(effect: Effect.Effect<A, E, R>) {
    const own = yield* Own
    if (isAmong(Array.take((yield* TxRef.get(state)).holders, 1), own)) return yield* effect
    const holder = {}
    return yield* Effect.acquireUseRelease(
      change(({ holders, underWay }) => ({
        holders: Array.append(holders, holder),
        underWay: Array.filter(underWay, (turn) => turn.isBeingDone || !own.has(turn))
      })),
      () =>
        once(({ holders, underWay }) => holders[0] === holder && Array.isReadonlyArrayEmpty(underWay)).pipe(
          Effect.andThen(owning(holder)(effect))
        ),
      () => change(({ holders }) => ({ holders: Array.filter(holders, (other) => other !== holder) }))
    )
  })
  return { page, hold }
})
