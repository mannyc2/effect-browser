/** Does acts one at a time, each inside the guards around it, and tells what became of it. */
import * as Array from "effect/Array"
import type * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Match from "effect/Match"
import * as Predicate from "effect/Predicate"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as String from "effect/String"
import { format } from "../../Act.ts"
import { Patience } from "../../Page.ts"
import { NotUsable, PageError, type Reason, Refused } from "../../PageError.ts"
import { Act, type Request, type Target } from "./actTypes.ts"
import { withoutSecrets } from "./addresses.ts"
import { isSame, pinned, placeOf } from "./approval.ts"
import type { Done } from "./changes.ts"
import { couldnt } from "./couldnt.ts"
import { inWords, isNowhere, isPoint } from "./find.ts"
import * as Keys from "./keys.ts"
import type { Element, Point } from "./outlineTypes.ts"
import { type Id, PageEvent, type Tab } from "./pageTypes.ts"
import * as Time from "./time.ts"
import { type Doing as Alone, Held, Hooks, type Turns } from "./turns.ts"

/** Tells an event of a page, on the page's clock. */
export type Tell = (
  event: (on: { readonly at: DateTime.Utc; readonly page: Id }) => PageEvent
) => Effect.Effect<unknown>

/** The points an act was asked for at, where that was a point and not an element. */
export interface Points {
  readonly on: Point | undefined
  readonly to: Point | undefined
}

/** What a kind of browser does itself. */
export interface Doing {
  readonly page: () => Tab
  readonly turns: Turns
  /** Waits until the tab can be acted on. */
  readonly ready: Effect.Effect<void>
  readonly url: Effect.Effect<string, Reason>
  /** The same for an act that goes elsewhere, which a page that hangs must not keep from being done. */
  readonly urlToLeave: Effect.Effect<string, Reason>
  /** The one element that is meant, once it is there, or the one that has the cursor, where Enter may be pressed. */
  readonly aim: (target: Target | "cursor" | "enter") => Effect.Effect<Element, Reason>
  /** Does an act. `reached` runs right before the page can first notice it, and fails if it mustn't be done any more. */
  readonly carryOut: (act: Act, points: Points, reached: Effect.Effect<void, Reason>) => Effect.Effect<void, Reason>
  readonly did: (done: Done) => void
  readonly tell: Tell
}

/** The page moved or replaced what an act is for, before the act came to it. */
const isMoving = (reason: Reason) => reason._tag === "NotUsable" && reason.because === "moving"
/** Whether an act came to nothing at all, so that the page can't have noticed it. A drag may have begun. */
const isMiss = (act: Act, reason: Reason) =>
  act._tag !== "Drag" &&
  (reason._tag === "NotFound" || reason._tag === "Refused" ||
    reason._tag === "NotUsable" && reason.because !== "replaced")
const pointOf = (target: Target | undefined) => target !== undefined && isPoint(target) ? target : undefined
const pointsOf = (request: Request): Points => ({
  on: pointOf("on" in request ? request.on : "over" in request ? request.over : undefined),
  to: request._tag === "Drag" ? pointOf(request.to) : undefined
})
/** A `Redacted` says that nobody may read it, and what a plain field holds is told to whoever reads the page. */
export const readable = /*#__PURE__*/ new Refused({
  why: "this field isn't for a secret, so anyone could read it there. If that is fine, give the text itself."
})
/** What is written in a field for a secret is one, though the program may not say so. */
const written = ({ isSecret }: Element, text: string | Redacted.Redacted) =>
  isSecret === true && Predicate.isString(text) ? Redacted.make(text) : text
/** An act in words, before its target is found. */
const tried = (request: Request): string => {
  const act = ({ _tag, on }: { readonly _tag: string; readonly on: Target }) =>
    `${String.toLowerCase(_tag)} ${inWords(on)}`
  return Match.valueTags(request, {
    Goto: ({ to }) => `go to ${withoutSecrets(to)}`,
    Back: () => "go back",
    Reload: () => "reload",
    Click: act,
    Hover: act,
    Drag: ({ on, to }) => `drag ${inWords(on)} to ${inWords(to)}`,
    Fill: act,
    Type: () => "type",
    Press: ({ keys }) => `press ${keys}`,
    Scroll: ({ over }) => over === undefined ? "scroll" : `scroll ${inWords(over)}`,
    Select: ({ on }) => `select in ${inWords(on)}`
  })
}

/** What a tab's `perform` does, in this kind of browser. */
export const make = ({ carryOut, did, page, ready, tell, turns, url, urlToLeave, ...doing }: Doing): Tab["perform"] => {
  const aim: Doing["aim"] = (target) =>
    !Predicate.isString(target) && isPoint(target) && isNowhere(target)
      ? Effect.fail(new NotUsable({ target: inWords(target), because: "hidden" }))
      : doing.aim(target)
  /** The page it is done to, and the keys that are held there. */
  const placeAt = (url: Doing["url"]) =>
    Effect.zipWith(url, Held, (url, held) => ({
      url,
      ...(Array.isReadonlyArrayNonEmpty(held) && { holding: held })
    }))
  const place = placeAt(url)
  const placeToLeave = placeAt(urlToLeave)
  /** Finds what an act is for, and gives the act on the page that has it. */
  const plan = (request: Request) =>
    Match.valueTags(request, {
      Goto: ({ to }) => Effect.map(placeToLeave, (place) => Act.cases.Goto.make({ ...place, to })),
      Back: () => Effect.map(placeToLeave, (place) => Act.cases.Back.make(place)),
      Reload: () => Effect.map(placeToLeave, (place) => Act.cases.Reload.make(place)),
      Click: ({ button, count, on }) =>
        Effect.zipWith(aim(on), place, (element, place) => Act.cases.Click.make({ ...place, element, button, count })),
      Hover: ({ on }) =>
        Effect.zipWith(aim(on), place, (element, place) => Act.cases.Hover.make({ ...place, element })),
      Drag: ({ on, to }) =>
        Effect.zipWith(
          Effect.zip(aim(on), aim(to)),
          place,
          ([element, to], place) => Act.cases.Drag.make({ ...place, element, to })
        ),
      Fill: ({ on, text }) =>
        Effect.zipWith(aim(on), place, (element, place) =>
          Act.cases.Fill.make({ ...place, element, text: written(element, text) })),
      Type: ({ text }) =>
        Effect.zipWith(aim("cursor"), place, (element, place) =>
          Act.cases.Type.make({ ...place, element, text: written(element, text) })),
      Press: ({ keys }) =>
        Effect.andThen(
          Keys.chord(keys),
          Effect.zipWith(aim(/Enter$/.test(keys) ? "enter" : "cursor"), place, (element, place) =>
            Act.cases.Press.make({ ...place, element, keys }))
        ),
      Scroll: ({ by, over }) =>
        over === undefined
          ? Effect.map(place, (place) =>
            Act.cases.Scroll.make({ ...place, by }))
          : Effect.zipWith(aim(over), place, (over, place) =>
            Act.cases.Scroll.make({ ...place, by, over })),
      Select: ({ on, options }) =>
        Effect.zipWith(aim(on), place, (element, place) =>
          Act.cases.Select.make({ ...place, element, options }))
    })

  /** One try, on what was found before, if anything. What is no longer as the guards judged it is another act. */
  const attempt = Effect.fnUntraced(function*(request: Request, alone: Alone, found?: Act) {
    const act = yield* plan(found === undefined ? request : pinned(request, found)).pipe(
      Effect.mapError(couldnt(tried(request)))
    )
    let reachedPage = false
    let another: Act | undefined
    const reached = Effect.map(Time.millis, (at) => {
      reachedPage = true
      did({ act, at })
    })
    const hooks = yield* Hooks
    /** Where an act had to pass a guard, what it is done to has to be what passed, whatever the page did since. */
    const isStillSo = (now: Act) =>
      Array.isReadonlyArrayEmpty(hooks) || act._tag === "Goto" ? Effect.void : plan(pinned(request, now)).pipe(
        Effect.catchTag("NotFound", ({ target }) => new NotUsable({ target, because: "moving" })),
        Effect.filterOrFail(
          (now) => isSame(act, now),
          (now) => {
            another = now
            return new NotUsable({ target: placeOf(act), because: "changed", by: placeOf(now) })
          }
        )
      )
    const once = (now: Act) => carryOut(now, pointsOf(request), Effect.andThen(isStillSo(now), reached))
    const happen = Effect.gen(function*() {
      const patience = yield* Patience
      const again = Effect.flatMap(plan(request), once).pipe(
        Effect.retry({ while: isMoving, schedule: Schedule.during(patience) })
      )
      yield* once(act).pipe(Effect.catchIf(isMoving, () => again))
    }).pipe(
      alone,
      Effect.mapError((reason) => {
        if (isMiss(act, reason)) reachedPage = false
        return new PageError({ tried: format(act), reason, reachedPage })
      })
    )
    const guarded = Array.reduceRight(
      hooks,
      happen,
      (perform, hook, i) => Effect.provideService(hook(perform, act, page()), Hooks, Array.drop(hooks, i + 1))
    )
    const result = yield* Effect.result(guarded)
    // What shows from now on is this act's doing too.
    if (reachedPage) yield* reached
    return { act, reachedPage, result, another: reachedPage || Result.isSuccess(result) ? undefined : another }
  })
  const whole = Effect.fnUntraced(function*(request: Request, alone: Alone) {
    yield* ready
    const startedAt = yield* Time.now
    const first = yield* attempt(request, alone)
    const { act, reachedPage, result } = first.another === undefined
      ? first
      : yield* attempt(request, alone, first.another)
    const failure = Result.isFailure(result) ? { error: result.failure.message } : {}
    yield* tell((on) => PageEvent.cases.Acted.make({ ...on, act, startedAt, reachedPage, ...failure }))
    return yield* Effect.fromResult(result)
  })
  return (request) => turns.act((alone) => whole(request, alone))
}
