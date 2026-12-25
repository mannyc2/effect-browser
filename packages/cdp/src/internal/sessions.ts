/** All sessions of one connection, and what each message of Chrome's does to them. Nothing here waits or runs an effect. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Exit from "effect/Exit"
import { constVoid } from "effect/Function"
import { CommandRefused, type Failure, SessionEnded } from "./failures.ts"
import * as Frames from "./frames.ts"
import { letGo, newTarget, overs, type Question, questions } from "./questions.ts"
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

  /** The sessions that Chrome tells of a question: of one without an id, each that the target has, this one first. */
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
  const asking = (question: Question, params: unknown): Asked => ({
    question,
    key: keyOf(question, params),
    told: new Map(),
    holders: [],
    isAnswered: false,
    isTold: false,
    refused: 0,
    stop: constVoid
  })
  /** Chrome doesn't wait for an answer to it any more. */
  const close = (asked: Asked) => {
    for (const { open } of asked.told.keys()) open.delete(asked)
    asked.told.clear()
  }
  /** Asks whoever comes next for an answer to a question, or gives the usual one if nobody is left. */
  const next = (asked: Asked) => {
    const { holders: [first], question, told } = asked
    const [here] = Array.filter(told, ([state]) => !isGone(state))
    if (here === undefined || asked.isAnswered) return
    if (first !== undefined) return first.holder.ask(told.get(first.on), asked)
    const [state, said] = here
    const mayHear = (other: State) =>
      !told.has(other) && other.over === undefined && (other.holders.get(question.method)?.size ?? 0) > 0
    if (!asked.isTold && Array.some(hearing(state, question), mayHear)) {
      asked.isTold = true
      // Whoever holds it on another session comes first. Chrome has told that one too before it answers this, or refuses to.
      const done = () => asked.holders.length === 0 && next(asked)
      return calls.set(post(root, "Browser.getVersion"), { state: root, method: "Browser.getVersion", done })
    }
    const usual = question.usual[asked.refused]
    if (usual === undefined) return close(asked)
    const { method, params, sessionId } = usual(said)
    const whose = sessionId === undefined ? state : states.get(sessionId)
    if (whose === undefined || isGone(whose) || (method === letGo && !whose.isHeld)) return close(asked)
    asked.isAnswered = true
    const done = (answer: Exit.Exit<unknown, Failure>) => {
      if (Exit.isSuccess(answer)) return close(asked)
      asked.isAnswered = false
      if (states.get(whose.id) === whose) asked.refused++
      next(asked)
    }
    calls.set(post(whose, method, params), { state: whose, method, done })
  }
  /** Those who hold a kind of question on a session may answer this one too, each as it was told there. */
  const offer = (asked: Asked, on: State, holders: Iterable<Holder>) => {
    const isAsked = asked.holders.length > 0
    asked.holders = [...asked.holders, ...Array.map(Array.fromIterable(holders), (holder) => ({ holder, on }))]
    if (!isAsked) next(asked)
  }
  /** Some of those who hold a question give no answer to it. */
  const pass = (asked: Asked, isDone: (one: Asked["holders"][number]) => boolean) => {
    const [first] = asked.holders
    asked.holders = Array.filter(asked.holders, (one) => !isDone(one))
    if (asked.holders[0] !== first) next(asked)
  }
  const openWith = (states: ReadonlyArray<State>, key: string) =>
    Array.filter(Array.flatMap(states, ({ open }) => [...open]), (asked) => asked.key === key)
  const put = (state: State, question: Question, params: unknown) => {
    const key = keyOf(question, params)
    if (!question.repeats) Array.forEach(openWith([state], key), close)
    // Chrome tells every session of the target, each in its own words: a pause has other breakpoints and objects on each.
    const [known] = openWith(Array.drop(hearing(state, question), 1), key)
    const asked = known ?? asking(question, params)
    asked.told.set(state, params)
    state.open.add(asked)
    const holders = state.over === undefined ? Array.reverse(state.holders.get(question.method) ?? []) : []
    if (known === undefined || holders.length > 0) offer(asked, state, holders)
  }
  /** Somebody else has answered it, or the page has gone on by itself. A handler of it would answer the next one. */
  const forget = (state: State, question: Question, params: unknown) => {
    for (const asked of openWith(hearing(state, question), keyOf(question, params))) {
      close(asked)
      if (!asked.isAnswered) asked.stop()
    }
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
    // The other sessions of its target still have to answer what both were told.
    for (const asked of state.open) {
      asked.told.delete(state)
      pass(asked, ({ on }) => on === state)
    }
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
    const over = overs[method]
    if (over !== undefined) forget(state, over, params)
    const question = questions[method]
    if (news[method] !== undefined) news[method](state, trusted(params))
    else if (question !== undefined) put(state, question, params)
  }

  return { root, states, calls, post, isGone, asking, askedFor, close, next, offer, pass, end, drop, decide, hear }
}
