/** What differs between two outlines of a page, element by element. */
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Locators from "effect/ui/testing/Locator"
import { Act } from "./actTypes.ts"
import { Change } from "./changeTypes.ts"
import { Element, type Node, type Outline, type Ref } from "./outlineTypes.ts"
import { tidy } from "./text.ts"
import * as Time from "./time.ts"
import * as Tree from "./tree.ts"

/** An act that reached the page, and when it last did. */
export interface Done {
  readonly act: Act
  readonly at: number
}
const isLoad = Act.isAnyOf(["Goto", "Back", "Reload"])

/**
 * What changed by itself in the last 10 seconds, how often, and when it last did: an element's own words, or what comes and
 * goes in it. What did so twice is a clock or a feed, which goes on whatever an act does. A page that fills in does so once.
 */
type Unrest = Map<string, { readonly times: number; readonly at: number }>

const states = ["disabled", "aria-expanded", "aria-selected", "aria-pressed"]
const nameOf = (state: string): string => String.replace(state, "aria-", "")
const stateOf = ({ attrs }: Node): string => {
  const on = Array.filter(states, (name) => attrs[name] !== undefined)
  return Array.join(Array.map(on, (name) => tidy(`${nameOf(name)} ${attrs[name]}`)), ", ") || "plain"
}
const isState = (text: string | undefined): boolean =>
  Array.some(["plain", ...Array.map(states, nameOf)], (name) => String.startsWith(`${text} `, `${name} `))
/** Whether an element's state changed, and not its words. A change is kept as data, so its texts have to tell. */
export const isOfState = ({ after, before }: Change): boolean => isState(before) && isState(after)
/** What an element itself shows, without what the elements in it show. */
const own = ({ children, props: { checked, value } }: Node): string => {
  if (checked !== undefined) return checked ? "ticked" : "clear"
  return value ?? tidy(Array.join(Array.map(children, (child) => child.tag === undefined ? child.text : " "), ""))
}
const shows = (node: Node): string => tidy(node.props.value ?? Locators.textOf(node)) || node.name

const places = (root: Node): ReadonlyMap<Ref, Tree.Path> => {
  const all = new Map<Ref, Tree.Path>()
  const visit = (node: Node, around: ReadonlyArray<Node>) => {
    const path: Tree.Path = [node, ...around]
    all.set(node.ref, path)
    Array.forEach(node.children, (child) => child.tag === undefined ? undefined : visit(child, path))
  }
  visit(root, [])
  return all
}
/** What a value belongs to, where the element itself has no name but its text: the text before it, or the head of its row. */
const caption = ([node, parent]: Tree.Path): string => {
  if (node.name !== "" && node.name !== shows(node)) return node.name
  const before = Array.takeWhile(parent?.children ?? [], (child) => child !== node)
  return String.takeRight(tidy(Array.join(Array.map(before, Locators.textOf), " ")), 40)
}

export const between = (
  before: Outline,
  after: Outline,
  at: DateTime.Utc,
  done?: Done,
  unrest: Unrest = new Map()
): ReadonlyArray<Change> => {
  const now = DateTime.toEpochMillis(at)
  const recent = done !== undefined && now - done.at < 3000 ? done.act : undefined
  for (const [what, { at }] of unrest) if (now - at >= 10_000) unrest.delete(what)
  if (before.root.ref !== after.root.ref) {
    const { root, title, url } = after
    return [
      new Change({
        kind: "appeared",
        element: new Element({ ref: root.ref, role: "document", name: title, within: "", leadsTo: url }),
        after: String.takeLeft(tidy(Locators.textOf(root)), 500),
        at,
        times: 1,
        ...(recent !== undefined && { followed: recent })
      })
    ]
  }
  const old = places(before.root)
  const there = places(after.root)
  const change = (kind: Change["kind"], path: Tree.Path, texts: Pick<Change, "before" | "after">) => {
    const [{ ref }, parent] = path
    const what = parent === undefined || old.has(ref) && there.has(ref) ? ref : `in ${parent.ref}`
    const { at: last, times } = unrest.get(what) ?? { at: 0, times: 0 }
    // What a page does once it has opened is its own doing.
    const followed = recent === undefined || isLoad(recent) || times > 1 ? undefined : recent
    if (followed === undefined) unrest.set(what, { times: last === now ? times : times + 1, at: now })
    const element = Tree.elementAt(path, { name: kind === "changed" ? caption(path) : undefined })
    return new Change({ kind, element, ...texts, at, times: 1, ...(followed !== undefined && { followed }) })
  }
  const changed = (path: Tree.Path, before: string, after: string) =>
    before === after ? [] : [change("changed", path, { before, after })]

  // What is in something that came or went did so with it.
  const isIn = (all: ReadonlyMap<Ref, Tree.Path>, [, parent]: Tree.Path) => parent !== undefined && all.has(parent.ref)
  const went = new Set(Array.filter(old.values(), (path) => !there.has(path[0].ref) && isIn(there, path)))
  const stayedOrCame = Array.flatMap(Array.fromIterable(there.values()), (path): ReadonlyArray<Change> => {
    const [node, parent] = path
    const was = old.get(node.ref)
    if (was !== undefined) {
      return [...changed(path, own(was[0]), own(node)), ...changed(path, stateOf(was[0]), stateOf(node))]
    }
    if (!isIn(old, path)) return []
    const text = shows(node)
    // A page that draws itself anew puts other elements in the place of the same ones.
    const twin = Array.findFirst(
      went,
      ([other, around]) => around?.ref === parent?.ref && other.tag === node.tag && other.role === node.role
    )
    return Option.match(twin, {
      onNone: () => text === "" ? [] : [change("appeared", path, { after: text })],
      onSome: (twin) => {
        went.delete(twin)
        return changed(path, shows(twin[0]), text)
      }
    })
  })
  const gone = Array.filter(went, ([node]) => shows(node) !== "")

  // What came and went before the page was read again: told as if it had been read meanwhile. What it was in may be gone too.
  const isBlank = (path: Tree.Path | undefined) => path === undefined || shows(path[0]) === ""
  const brief = Array.filter(
    Tree.glimpsed(before, after),
    ({ node }) => shows(node) !== "" && isBlank(old.get(node.ref)) && isBlank(there.get(node.ref))
  )
  const cameAndWent = Array.flatMap(brief, ({ node, within }) => {
    const text = shows(node)
    const line = old.get(node.ref) && there.get(node.ref)
    if (line !== undefined) return [...changed(line, "", text), ...changed(line, text, "")]
    const around = Array.findFirst(within, (ref) => there.has(ref) || old.has(ref)).pipe(
      Option.flatMapNullishOr((ref) => there.get(ref) ?? old.get(ref)),
      Option.getOrElse((): Tree.Path => [after.root])
    )
    const [{ ref }] = around
    const isOnlyIn = (all: typeof old, others: typeof old) =>
      Array.some(
        all.get(ref)?.[0].children ?? [],
        (child) =>
          child.tag !== undefined && child.tag === node.tag && child.role === node.role && !others.has(child.ref)
      )
    // Where a page puts one in place of another over and over, this is only one more of them.
    if (isOnlyIn(old, there) && isOnlyIn(there, old)) return []
    if (Array.some(brief, (other) => Array.contains(within, other.node.ref))) return []
    const path: Tree.Path = [node, ...around]
    return [change("appeared", path, { after: text }), change("went", path, { before: text })]
  })
  return [
    ...stayedOrCame,
    ...Array.map(gone, (path) => change("went", path, { before: shows(path[0]) })),
    ...cameAndWent
  ]
}

/** What changes from one outline of a page to the next, with the last act where it was that act's doing. */
export const follow = <E>(
  outlines: Stream.Stream<Outline, E>,
  lastAct: () => Done | undefined
): Stream.Stream<Change, E> =>
  Stream.suspend(() => {
    const unrest: Unrest = new Map()
    return Stream.mapAccumEffect(outlines, () => Option.none<Outline>(), (before, after) =>
      Effect.map(Time.now, (at) => [
        Option.some(after),
        Option.match(before, {
          onNone: () => [],
          onSome: (before) => between(before, after, at, lastAct(), unrest)
        })
      ]))
  })
