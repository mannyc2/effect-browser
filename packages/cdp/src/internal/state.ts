/** What is known of one session. It changes in the moment that Chrome's word is read, so nobody sees it half done. */
import type { Protocol } from "devtools-protocol"
import * as Deferred from "effect/Deferred"
import type * as Fiber from "effect/Fiber"
import type { SessionEnded } from "./failures.ts"
import type { Asked, Follower, Holder } from "./session.ts"

/** How Chrome tells of a target that a session has begun with. */
export type Told = Protocol.Target.AttachedToTargetEvent

export class State {
  over: SessionEnded | undefined
  readonly ended = Deferred.makeUnsafe<never, SessionEnded>()
  readonly children = new Set<State>()
  readonly followers = new Map<string, Set<Follower>>()
  readonly holders = new Map<string, Set<Holder>>()
  /** The questions without an answer yet. */
  readonly open = new Set<Asked>()
  /** What is on, with the parameters that each part of the program gave for it. */
  readonly on = new Map<string, ReadonlyArray<object>>()
  /** What is told and not done yet. */
  readonly telling = new Set<Fiber.Fiber<unknown>>()
  /** The targets that `attach` has asked for, and what Chrome tells of them until it is clear which session is whose. */
  attaching: ReadonlyArray<string> = []
  readonly undecided = new Map<Told, Deferred.Deferred<void>>()
  readonly id: string
  readonly parent: State | undefined
  /** Of a connection's first session Chrome tells nothing. */
  readonly told: Told | undefined
  /** Its target waits to run its first line. */
  isHeld: boolean
  /** It was made by `attach`, so it is nobody else's to hear of. */
  isOwn = false
  constructor(id: string, parent?: State, told?: Told) {
    this.id = id
    this.parent = parent
    this.told = told
    this.isHeld = told?.waitingForDebugger ?? false
  }
  /** A tab that its opener can't reach has no process while it is held: it does what it is told, but answers only later. */
  get isMute(): boolean {
    return this.isHeld && this.over === undefined && this.told?.targetInfo.type === "page" &&
      !this.told.targetInfo.canAccessOpener
  }
}
