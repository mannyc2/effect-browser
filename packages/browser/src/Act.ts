/**
 * An act is one thing about to be done to a page: a click, a key press, a navigation. It is data, so whoever wants to
 * watch, slow down, count or refuse what a program does sees each act first. Pipe a program through `guard` or `transform`
 * and that holds for all it does, in every tab, an agent's tool calls included.
 */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { Act, type Request, type Target } from "./internal/page/actTypes.ts"
import { withoutSecrets } from "./internal/page/addresses.ts"
import { why } from "./internal/page/causes.ts"
import { couldnt } from "./internal/page/couldnt.ts"
import type { Element } from "./internal/page/outlineTypes.ts"
import { Page } from "./internal/page/pageTypes.ts"
import { quoted } from "./internal/page/text.ts"
import { type Hook, Hooks } from "./internal/page/turns.ts"
import { PageError, Refused } from "./PageError.ts"

export { Act, Text } from "./internal/page/actTypes.ts"
export type { Request, Target }

/** What a refusal says it was for, until the act it is given for is known. */
const that = "do that"
/** Refuses an act, from `guard` or `transform`, and says why. An agent is told. */
export const refuse = (why: string): Effect.Effect<never, PageError> => Effect.fail(couldnt(that)(new Refused({ why })))
const named = (act: Act) => (error: PageError) => error.tried === that ? couldnt(format(act))(error.reason) : error

/** Puts something around every act of a program, and says whether it `judges` them. */
const wrap = <A, E, R, R1>(
  program: Effect.Effect<A, E, R>,
  judges: boolean,
  f: (perform: Effect.Effect<void, PageError>, act: Act) => Effect.Effect<void, PageError, R1>
): Effect.Effect<A, E, R | Exclude<R1, Page>> =>
  Effect.contextWith((around: Context.Context<Exclude<R1, Page>>) => {
    const hook: Hook = {
      judges,
      around: (perform, act, page) =>
        f(perform, act).pipe(
          Effect.mapError(named(act)),
          Effect.provideService(Page, page),
          Effect.updateContext((own: Context.Context<never>) => Context.merge(around, own))
        )
    }
    return Effect.updateService(program, Hooks, (hooks) => [hook, ...hooks])
  })

/**
 * Wraps every act of a program, as `HttpClient.transform` wraps requests: `perform` lets the act happen, and what comes
 * before, after or instead is up to you. The page at hand in `f` is the one acted on, and acts done there aren't wrapped
 * by it again. What decides whether an act may happen is better a `guard`: only for that one is the page looked at once
 * more right before, in case the act would be another by then.
 */
export const transform: {
  <R1 = never>(
    f: (perform: Effect.Effect<void, PageError>, act: Act) => Effect.Effect<void, PageError, R1>
  ): <A, E, R>(program: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R | Exclude<R1, Page>>
  <A, E, R, R1 = never>(
    program: Effect.Effect<A, E, R>,
    f: (perform: Effect.Effect<void, PageError>, act: Act) => Effect.Effect<void, PageError, R1>
  ): Effect.Effect<A, E, R | Exclude<R1, Page>>
} = /*#__PURE__*/ dual(
  2,
  <A, E, R, R1>(
    program: Effect.Effect<A, E, R>,
    f: (perform: Effect.Effect<void, PageError>, act: Act) => Effect.Effect<void, PageError, R1>
  ): Effect.Effect<A, E, R | Exclude<R1, Page>> => wrap(program, false, f)
)

const isPageError = /*#__PURE__*/ Schema.is(PageError)

/**
 * Asks before every act of a program: `agent.pipe(Act.guard((act) => …))`. If `check` answers `false` or fails, the act is
 * refused before it happens. An act has to pass every guard around it, and keeps its turn meanwhile. The page at hand in
 * `check` is the one the act is for. Where the page has changed what the act is for by the time it would happen, `check` is
 * asked once more, about how it is now.
 */
export const guard: {
  <E1 = never, R1 = never>(
    check: (act: Act) => Effect.Effect<boolean | void, E1, R1>
  ): <A, E, R>(program: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R | Exclude<R1, Page>>
  <A, E, R, E1 = never, R1 = never>(
    program: Effect.Effect<A, E, R>,
    check: (act: Act) => Effect.Effect<boolean | void, E1, R1>
  ): Effect.Effect<A, E, R | Exclude<R1, Page>>
} = /*#__PURE__*/ dual(
  2,
  <A, E, R, E1, R1>(
    program: Effect.Effect<A, E, R>,
    check: (act: Act) => Effect.Effect<boolean | void, E1, R1>
  ): Effect.Effect<A, E, R | Exclude<R1, Page>> =>
    wrap(program, true, (perform, act) =>
      check(act).pipe(
        Effect.catchCause((cause) => {
          const error = Cause.squash(cause)
          if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt
          return isPageError(error) ? Effect.fail(error) : refuse(why(cause))
        }),
        Effect.flatMap((passes) => passes === false ? refuse("A guard said no.") : perform)
      ))
)

/**
 * Runs `effect` while every other act of the program waits, in the whole browser, until it ends. The act under way
 * finishes first, and reading goes on. A guard can do this before it decides.
 */
export const pauseUntil: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R | Page> =
  /*#__PURE__*/ Effect.fn("effect-browser/Act/pauseUntil")(function*<A, E, R>(effect: Effect.Effect<A, E, R>) {
    const { hold } = yield* Page
    return yield* hold(effect)
  })

const said = (text: string | Redacted.Redacted) => Redacted.isRedacted(text) ? "<redacted>" : quoted(text)
const percent = (share: number) => `${Math.round(100 * share)}%`
const called = ({ at, name, role }: Element) => {
  const words = name === "" ? `the ${role}` : quoted(name)
  // A point on the page itself is on nothing in particular.
  return at === undefined || role === "page" ? words : `${words} at ${percent(at.x)}, ${percent(at.y)}`
}

/** An act in words, such as `fill "Email" with "me@example.com"`, `press Enter` or `go to https://example.com`. */
export const format = (act: Act): string => {
  const words = Act.match(act, {
    Goto: ({ to }) => `go to ${withoutSecrets(to)}`,
    Back: () => "go back",
    Reload: () => "reload",
    Click: ({ button, count, element }) =>
      `${count === 2 ? "double-" : ""}${button === "left" ? "" : `${button}-`}click ${called(element)}`,
    Hover: ({ element }) => `hover ${called(element)}`,
    Drag: ({ element, to }) => `drag ${called(element)} to ${called(to)}`,
    Fill: ({ element, text }) => `fill ${called(element)} with ${said(text)}`,
    Type: ({ text }) => `type ${said(text)}`,
    Press: ({ keys }) => `press ${keys}`,
    Scroll: ({ by, over }) => `scroll ${over === undefined ? "" : `${called(over)} `}by ${by.x}, ${by.y}`,
    Select: ({ element, options }) => `select ${Array.join(Array.map(options, quoted), ", ")} in ${called(element)}`
  })
  return act.holding === undefined ? words : `${words} holding ${Array.join(act.holding, "+")}`
}
