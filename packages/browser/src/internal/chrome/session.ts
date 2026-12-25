/** What a page does on the session at hand later, when no session is at hand any more, in the reasons that a page gives. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import { BrowserLost, CommandFailed, PageGone } from "../../PageError.ts"
import type { Commands } from "../page/pageTypes.ts"

/** Commands that set something up, which Chrome answers with nothing. */
export const answersNothing =
  /^(Emulation|Network|Page)\.(set(?!VirtualTimePolicy|Cookie$)|enable|clear|emulate(?!NetworkConditionsByRule))/
/** A command by its name, as a program gives it to `Page.send`. */
export const named = <M extends keyof Commands>(method: M) =>
  Cdp.command<Commands[M]["paramsType"], Commands[M]["returnType"]>(method, answersNothing.test(method))

export type Failure = BrowserLost | CommandFailed | PageGone
const asFailure = (error: Cdp.Failure): Failure => {
  if (error._tag === "CommandRefused") return new CommandFailed({ method: error.method, message: error.why })
  if (error.because === "lost") return new BrowserLost({ cause: error.cause })
  return new PageGone({ because: error.because === "crashed" ? "crashed" : "closed" })
}

/** What Chrome waits for an answer to that only a program can give. `onDialog` has the dialogs. */
const isQuestion =
  /^(Debugger\.paused|DeviceAccess\.deviceRequestPrompted|FedCm\.dialogShown|Fetch\.(authRequired|requestPaused))$/

/** The session of the browser, or of a tab. */
export type Session = Effect.Success<typeof here>
export const here = /*#__PURE__*/ Effect.map(Cdp.Session, (session) => ({
  send: <A, R>(commands: Effect.Effect<A, Cdp.Failure, R>): Effect.Effect<A, Failure, Exclude<R, Cdp.Session>> =>
    Effect.mapError(Effect.provideService(commands, Cdp.Session, session), asFailure),
  /**
   * An input that a page closes its tab on has come there, though nobody answers. What wasn't sent by then fails. A page that hangs
   * answers never, and an input is there all the same.
   */
  input: <R>(input: Effect.Effect<void, Cdp.Failure, R>): Effect.Effect<void, Failure, Exclude<R, Cdp.Session>> =>
    Effect.provideService(input, Cdp.Session, session).pipe(
      Effect.catchIf(
        (error) => error._tag === "SessionEnded" && error.because === "closed" && error.unanswered !== undefined,
        () => Effect.void
      ),
      Effect.timeoutOption("5 seconds"),
      Effect.asVoid,
      Effect.mapError(asFailure)
    ),
  tell: <R>(commands: Effect.Effect<unknown, Cdp.Failure, R>): Effect.Effect<void, never, Exclude<R, Cdp.Session>> =>
    Effect.provideService(Cdp.tell(commands), Cdp.Session, session),
  /** Whoever follows one of Chrome's questions by its name answers it by name too. */
  on: <A>(event: Cdp.Event<string, A>): Stream.Stream<A, Failure> =>
    Stream.unwrap(
      Effect.map(
        isQuestion.test(event.method) ? Cdp.hold({ ...event, isQuestion: true }) : Cdp.subscribe(event),
        Stream.fromQueue
      )
    ).pipe(
      Stream.provideService(Cdp.Session, session),
      Stream.mapError(asFailure)
    ),
  ended: Effect.mapError(session.ended, asFailure)
}))
