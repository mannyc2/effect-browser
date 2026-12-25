/** Finding the one element that is meant. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Stream from "effect/Stream"
import type { Locator } from "effect/ui/testing/Locator"
import { Ambiguous, NotFound } from "../../PageError.ts"
import type { Target } from "./actTypes.ts"
import type { Node, Outline, Point } from "./outlineTypes.ts"
import * as Tree from "./tree.ts"

export const isPoint = (target: Target): target is Point => !Predicate.isString(target) && "x" in target
/** A miscalculated point is no place, though Chrome would take it for the window's edge. */
export const isNowhere = ({ x, y }: Point): boolean => !(Number.isFinite(x) && Number.isFinite(y))
export const isLocator = (target: Target): target is Locator => !Predicate.isString(target) && "all" in target
const isNode = (target: Target): target is Node => !Predicate.isString(target) && "ref" in target && "tag" in target
export const inWords = (target: Target): string => {
  if (Predicate.isString(target)) return target
  if (isPoint(target)) return `the point ${target.x}, ${target.y}`
  if (isLocator(target)) return target.description
  // A program that found an element never wrote its ref, so that alone would say nothing.
  return isNode(target) ? `${Tree.describe(target)} (${target.ref})` : target.ref
}

/** The innermost element at a point, and of those that overlap there, the last. */
const under = (node: Node, at: Point): Option.Option<Node> => {
  const { box } = node
  const isIn = at.x >= box.x && at.y >= box.y && at.x <= box.x + box.width && at.y <= box.y + box.height
  return Array.findLast(node.children, (child) => child.tag === undefined ? Option.none() : under(child, at)).pipe(
    Option.orElse(() => isIn ? Option.some(node) : Option.none())
  )
}
export const matches = (target: Target, { root }: Outline): ReadonlyArray<Node> => {
  if (isLocator(target)) return target.all(root)
  if (isPoint(target)) return [Option.getOrElse(under(root, target), () => root)]
  const ref = Predicate.isString(target) ? target : target.ref
  return Option.toArray(Option.map(Tree.pathTo(root, ref), Array.headNonEmpty))
}

/**
 * What there is now if it will do, or else the first that will, for up to `patience` milliseconds. It looks once at
 * least, however little patience there is and however long the page takes to answer.
 */
export const firstOf = <A, E>(
  all: Stream.Stream<A, E>,
  willDo: (one: A) => boolean,
  patience: number
): Effect.Effect<Option.Option<A>, E> =>
  Stream.runHead(all).pipe(
    Effect.filterOrElse(Option.exists(willDo), () =>
      all.pipe(
        Stream.filter(willDo),
        Stream.runHead,
        Effect.timeoutOption(patience),
        Effect.map(Option.flatten)
      ))
  )

/** Waits up to `patience` milliseconds until something matches, and fails unless it is one element. */
export const one = /*#__PURE__*/ Effect.fnUntraced(function*<E>(
  page: { readonly outlines: Stream.Stream<Outline, E>; readonly settled: Effect.Effect<void, E> },
  target: Target,
  patience: number
): Effect.fn.Return<readonly [Outline, Node], E | NotFound | Ambiguous> {
  let latest = Option.none<Outline>()
  const looks = Stream.map(page.outlines, (outline) => {
    latest = Option.some(outline)
    return { outline, nodes: matches(target, outline) }
  })
  const look = firstOf(looks, ({ nodes }) => Array.isReadonlyArrayNonEmpty(nodes), patience)
  let found = yield* look
  if (Option.exists(found, ({ nodes }) => nodes.length > 1)) {
    // Two may show for a moment, while one takes the other's place.
    yield* page.settled
    found = yield* look
  }
  const words = inWords(target)
  const { nodes, outline } = Option.getOrElse(found, () => ({ nodes: Array.empty<Node>(), outline: undefined }))
  const [node, ...others] = nodes
  if (node === undefined || outline === undefined) {
    const closest = Option.match(latest, {
      onNone: () => [],
      onSome: (outline) => isLocator(target) ? Tree.closest(outline, words) : []
    })
    return yield* new NotFound({ target: words, closest })
  }
  if (Array.isArrayNonEmpty(others)) {
    return yield* new Ambiguous({ target: words, matches: Array.map(Array.take(nodes, 5), Tree.describe) })
  }
  return [outline, node]
})
