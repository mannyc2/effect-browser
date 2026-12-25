/** All sessions of one connection, and what each message of Chrome's does to them. Nothing here waits or runs an effect. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Exit from "effect/Exit"
import { CommandRefused, type Failure, SessionEnded } from "./failures.ts"
import * as Frames from "./frames.ts"
import { letGo, newTarget, type Question, questions } from "./questions.ts"
import type { Asked, Holder } from "./session.ts"
import { State, type Told } from "./state.ts"
import { trusted } from "./trusted.ts"

/** A command whose answer somebody waits for. */
export interface Call {
  readonly state: State
  readonly method: string
  readonly done: (answer: Exit.Exit<unknown, Failure>) => void
}
export type Sessions = ReturnType<typeof makeSessions>

/** Chrome's code for "Session with given id not found." */
const noSuchSession = -32001

export const keyOf = ({ id, method }: Question, params: unknown): string =>
  id === undefined ? method : `${method} ${trusted<Record<string, string>>(params)[id]}`

export const makeSessions = (send: (message: string) => void) => {
  const calls = new Map<number, Call>()
  const root = new State("")
  const states = new Map([["", root]])
  let last = 0

  /** Sends a command and gives its number. Nobody hears its answer who isn't in `calls`. */
  const post = (state: State, method: string, params: object = {}): number => {
    if (method === letGo) state.isHeld = false
    send(Frames.write({ id: ++last, method, params, ...(state !== root && { sessionId: state.id }) }))
    return last
  }

  /** Chrome doesn't know the session any more. One whose target crashed is still there, for when that is loaded again. */
  const isGone = (state: State): boolean =>
    states.get(state.id) !== state || (state.over !== undefined && state.over.because !== "crashed")

  /** The sessions that hear of a question: of one without an id, each that its target has, this one first. */
  const hearing = (state: State, question: Question | undefined): ReadonlyArray<State> => {
    const target = state.told?.targetInfo.targetId
    if (question === undefined || question.id !== undefined || target === undefined) return [state]
    return [
      state,
      ...Array.filter(states.values(), (other) => other !== state && other.told?.targetInfo.targetId === target)
    ]
  }
  /** The open question that a command on a session answers. */
  const askedFor = (state: State, question: Question, params: unknown): Asked | undefined => {
    const key = keyOf(question, params)
    for (const { open } of hearing(state, question)) {
      for (const asked of open) if (asked.key === key && !asked.isAnswered) return asked
    }
    return undefined
  }
  /** Asks whoever comes next for an answer to a question, or gives the usual one if nobody is left. */
  const next = (asked: Asked) => {
    const state = states.get(asked.on)
    if (state === undefined || isGone(state) || asked.isAnswered || !state.open.has(asked)) return
    const [holder] = asked.holders
    if (holder !== undefined) return holder.ask(asked)
    const { method, params, sessionId } = asked.question.usual(asked.params)
    const whose = sessionId === undefined ? state : states.get(sessionId)
    if (whose === undefined || isGone(whose) || (method === letGo && !whose.isHeld)) return state.open.delete(asked)
    asked.isAnswered = true
    calls.set(post(whose, method, params), { state: whose, method, done: () => state.open.delete(asked) })
  }
  /** A holder gives no answer to a question. */
  const pass = (asked: Asked, holder: Holder) => {
    const at = asked.holders.indexOf(holder)
    if (at !== -1) asked.holders.splice(at, 1)
    if (at === 0) next(asked)
  }
  const put = (state: State, question: Question, params: unknown) => {
    const key = keyOf(question, params)
    const [, ...others] = hearing(state, question)
    // Chrome tells every session of a target of it. One has told of it already, and Chrome hasn't its answer yet.
    if (Array.some(others, ({ open }) => Array.some([...open], (asked) => asked.key === key))) return
    if (!question.repeats) { for (const asked of state.open) if (asked.key === key) state.open.delete(asked) }
    const holders = Array.flatMap(
      [state, ...others],
      ({ holders, over }) => over === undefined ? Array.reverse(holders.get(question.method) ?? []) : []
    )
    const asked: Asked = { on: state.id, key, question, params, holders, isAnswered: false }
    state.open.add(asked)
    next(asked)
  }

  /** Ends a session and those inside it. Everybody who waits for something on them hears why. */
  const end = (state: State, why: SessionEnded) => {
    if (state.over !== undefined) return
    state.over = why
    for (const child of state.children) end(child, why)
    // First of all, so that a program that keeps a list of sessions has this one off it before a command on it fails.
    Deferred.doneUnsafe(state.ended, Exit.fail(why))
    for (const [id, call] of calls) {
      if (call.state !== state) continue
      calls.delete(id)
      call.done(Exit.fail(new SessionEnded({ because: why.because, cause: why.cause, unanswered: call.method })))
    }
    for (const followers of state.followers.values()) for (const follower of followers) follower.end(why)
    for (const holders of state.holders.values()) for (const holder of holders) holder.end(why)
  }
  /** Ends a session that Chrome doesn't know any more, and with it those inside it. */
  const drop = (state: State, why: SessionEnded) => {
    for (const child of state.children) drop(child, why)
    end(state, why)
    states.delete(state.id)
    state.parent?.children.delete(state)
  }

  const tellOf = (parent: State, told: Told, decided = Deferred.makeUnsafe<void>()) => {
    if (Array.contains(parent.attaching, told.targetInfo.targetId)) return parent.undecided.set(told, decided)
    if (states.get(told.sessionId)?.isOwn === false) put(parent, newTarget, told)
    Deferred.doneUnsafe(decided, Exit.void)
  }
  const begin = (parent: State, told: Told) => {
    const state = new State(told.sessionId, parent, told)
    states.set(state.id, state)
    parent.children.add(state)
    tellOf(parent, told)
  }
  /** Chrome tells of the session that `attach` asked for as of any other. Its answer, or its refusal, says which that was. */
  const decide = (parent: State, targetId: string, own?: string): State | undefined => {
    const state = own === undefined ? undefined : states.get(own)
    if (state !== undefined) state.isOwn = true
    parent.attaching = Array.remove(parent.attaching, parent.attaching.indexOf(targetId))
    const undecided = [...parent.undecided]
    parent.undecided.clear()
    for (const [told, decided] of undecided) tellOf(parent, told, decided)
    return state
  }

  /** What Chrome says of the sessions themselves. */
  const news: Record<string, (state: State, params: never) => void> = {
    "Target.attachedToTarget": begin,
    "Target.detachedFromTarget": (_, { sessionId }: Protocol.Target.DetachedFromTargetEvent) => {
      const state = states.get(sessionId)
      if (state !== undefined) drop(state, new SessionEnded({ because: "closed" }))
    },
    "Inspector.detached": (state, { reason }: Protocol.Inspector.DetachedEvent) =>
      end(state, new SessionEnded({ because: /closed|gone/.test(reason) ? "closed" : "detached", cause: reason })),
    // A person may have answered it, or another program. An answer that comes later would go to the next dialog.
    "Page.javascriptDialogClosed": ({ open }) => {
      for (const asked of open) if (asked.key === "Page.javascriptDialogOpening") open.delete(asked)
    },
    "Inspector.targetCrashed": (state) => end(state, new SessionEnded({ because: "crashed" })),
    // A crashed tab that is loaded again goes on in the session it had. To this program it is a new one.
    "Inspector.targetReloadedAfterCrash": (state) => {
      if (state.parent === undefined || state.told === undefined || state.isOwn) return
      drop(state, new SessionEnded({ because: "crashed" }))
      begin(state.parent, { ...state.told, waitingForDebugger: false })
    }
  }
  const hearAnswer = (id: number, { error, result }: Frames.Frame) => {
    const call = calls.get(id)
    if (call === undefined) return
    calls.delete(id)
    if (error?.code === noSuchSession && call.state !== root) {
      const why = new SessionEnded({ because: "detached", cause: error.message })
      drop(call.state, why)
      return call.done(Exit.fail(why))
    }
    call.done(
      error === undefined
        ? Exit.succeed(result)
        : Exit.fail(new CommandRefused({ method: call.method, code: error.code, why: error.message }))
    )
  }
  const hear = (message: string) => {
    const frame = Frames.read(message)
    if (frame.id !== undefined) return hearAnswer(frame.id, frame)
    const { method = "", params, sessionId = "" } = frame
    const state = states.get(sessionId)
    if (state === undefined) return
    if (state.over === undefined) {
      for (const follower of state.followers.get(method) ?? []) follower.tell(params, method)
    }
    const question = questions[method]
    if (news[method] !== undefined) news[method](state, trusted(params))
    else if (question !== undefined) put(state, question, params)
  }

  return { root, states, calls, post, isGone, hearing, askedFor, next, pass, end, drop, decide, hear }
}
