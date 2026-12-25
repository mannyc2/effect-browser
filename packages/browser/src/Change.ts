/** What visibly changed on a page, element by element. */
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as Act from "./Act.ts"
import { withoutSecrets } from "./internal/page/addresses.ts"
import { between, isOfState } from "./internal/page/changes.ts"
import { Change } from "./internal/page/changeTypes.ts"
import { unlessClosed } from "./internal/page/closed.ts"
import type { Element, Outline } from "./internal/page/outlineTypes.ts"
import { Page } from "./internal/page/pageTypes.ts"
import { next } from "./internal/page/streams.ts"
import { cut, quoted } from "./internal/page/text.ts"
import * as Time from "./internal/page/time.ts"
import type { PageError } from "./PageError.ts"

export { Change } from "./internal/page/changeTypes.ts"

const kindOf = (first: Change["kind"], last: Change["kind"]): Change["kind"] => {
  if (first === "appeared") return last === "went" ? "came and went" : "appeared"
  return first === "went" ? "changed" : last
}
const folded = (first: Change, last: Change): Change => {
  const kind = kindOf(first.kind, last.kind)
  const after = kind === "came and went" ? first.after : last.after
  return new Change({
    kind,
    element: last.element,
    at: first.at,
    times: first.times + last.times,
    ...(first.before !== undefined && { before: first.before }),
    ...(after !== undefined && { after }),
    ...(last.followed !== undefined && { followed: last.followed })
  })
}
/**
 * One change for each element: how it was at first, and how it is at last. A change of its state, such as whether it is
 * open, is one of its own. A value that ended as it began is left out. An element that came and went is kept.
 */
export const net = (changes: Iterable<Change>): ReadonlyArray<Change> => {
  const all = new Map<string, Change>()
  for (const change of changes) {
    const { element: { ref }, kind } = change
    const state = `${ref} state`
    // What has gone has no state any more.
    if (kind === "went") all.delete(state)
    const which = isOfState(change) ? state : ref
    const first = all.get(which)
    all.set(which, first === undefined ? change : folded(first, change))
  }
  return Array.filter(all.values(), ({ after, before, kind }) => kind !== "changed" || before !== after)
}

/** Runs `effect`, waits until the page has settled, and returns the net changes meanwhile. */
export const during: <A, E, R>(
  effect: Effect.Effect<A, E, R>
) => Effect.Effect<ReadonlyArray<Change>, E | PageError, R | Page> = /*#__PURE__*/ Effect.fn(
  "effect-browser/Change/during"
)(function*<A, E, R>(effect: Effect.Effect<A, E, R>) {
  const page = yield* Page
  const started = yield* Deferred.make<void, PageError>()
  const changes: Array<Change> = []
  let seen = Option.none<Outline>()
  const look = (outline: Outline) =>
    Effect.map(Time.now, (at) => {
      if (Option.isSome(seen)) changes.push(...between(seen.value, outline, at))
      seen = Option.some(outline)
    })
  const watching = yield* page.outlines.pipe(
    Stream.runForEach((outline) => Effect.andThen(look(outline), Deferred.succeed(started, undefined))),
    Effect.catch((error) => Deferred.fail(started, error)),
    Effect.forkChild
  )
  yield* Deferred.await(started)
  // A program may go on after a failure, and shouldn't read the page for this any more.
  yield* Effect.onError(effect, () => Fiber.interrupt(watching))
  yield* page.settled.pipe(
    Effect.ensuring(Fiber.interrupt(watching)),
    Effect.andThen(next(page.outlines)),
    Effect.flatMap(look),
    unlessClosed
  )
  return net(changes)
})

const placeOf = ({ within }: Element, lead: string) => within === "" ? "" : `${lead} ${within}`
const line = ({ after, before, element, followed, kind, times }: Change): string => {
  const said = (text = "") => quoted(cut(text, 200))
  const what = element.name === "" ? `the ${element.role}${placeOf(element, " in")}` : quoted(element.name)
  const words = kind === "changed"
    ? `${what} changed from ${said(before)} to ${said(after)}`
    : element.role === "document"
    ? `The page ${what} opened, at ${withoutSecrets(element.leadsTo ?? "no address")}`
    : `${said(after ?? before)} ${kind}${placeOf(element, ", in")}`
  const steps = times > (kind === "came and went" ? 2 : 1) ? `, in ${times} steps` : ""
  return `${words}${steps}${followed === undefined ? "" : `, after ${Act.format(followed)}`}`
}
/** The changes in words, a line each: `"Total" changed from "€90" to "€84", after click "Apply"`. */
export const format = (changes: ReadonlyArray<Change>): string => Array.join(Array.map(changes, line), "\n")
