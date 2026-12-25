/** The outline of what a page mirrors, and its elements in words. */
import * as Array from "effect/Array"
import * as Brand from "effect/Brand"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as Locators from "effect/ui/testing/Locator"
import { Element, type Node, type Outline, type Point, type Ref, type Text } from "./outlineTypes.ts"
import { cut, tidy, titled } from "./text.ts"
import { controls } from "./words.ts"

/** An element as the page's mirror gives it: all of a `Node` but what only the whole tree tells. */
export interface Mirrored extends Locators.Node {
  readonly tag: string
  readonly ref: string
  /** Here an `id`, and what refers to one, says which shadow root or frame it is in, if any. */
  readonly attrs: Record<string, string>
  /** The `id` and the `for` that a program knows it by, where those are other ones. */
  readonly ids?: Record<string, string> | undefined
  readonly props: Node["props"]
  readonly box: Node["box"]
  readonly inView: boolean
  readonly children: ReadonlyArray<Mirrored | Text>
}

/** A ref as the page's mirror gives it, which is one already: checking each would take longer than reading the page. */
export const refOf = /*#__PURE__*/ Brand.nominal<Ref>()

const empty: Node = {
  tag: "body",
  ref: refOf("e0"),
  role: "",
  name: "",
  attrs: {},
  props: {},
  box: { x: 0, y: 0, width: 0, height: 0 },
  inView: false,
  children: []
}

/** Something that showed after the reading of a page that has this number, and was gone by a later one. */
export interface Glimpse<out N = Node, out R = Ref> {
  readonly came: number
  /** What it was in, the innermost first. */
  readonly within: ReadonlyArray<R>
  readonly node: N
}
/** The number of the reading that gave an outline, and its glimpses. They are no part of what the page shows. */
const readings = /*#__PURE__*/ new WeakMap<
  Outline,
  { readonly reading: number; readonly glimpses: ReadonlyArray<Glimpse> }
>()
/** What showed on a page between two readings, and is in neither. */
export const glimpsed = (before: Outline, after: Outline): ReadonlyArray<Glimpse> => {
  const from = readings.get(before)?.reading ?? Infinity
  return Array.filter(readings.get(after)?.glimpses ?? [], ({ came }) => came >= from)
}

/** Adds what only the whole tree tells: every element's role and accessible name. */
const named = (root: Mirrored): Node => {
  const known = new Map(Array.map(HtmlLocator.accessibleElements(root), (element) => [element.node, element]))
  const build = (node: Mirrored): Node => {
    const { name = "", role = "" } = known.get(node) ?? {}
    const { ids, ...own } = node
    const { checked, value } = node.props
    // Locators name it again, and by these ids alone it could get the label of another.
    const isLabelled = (value ?? checked ?? node.attrs["aria-labelledby"]) !== undefined && name !== ""
    return {
      ...own,
      attrs: ids === undefined ? node.attrs : { ...node.attrs, ...ids, ...(isLabelled && { "aria-label": name }) },
      ref: refOf(node.ref),
      role,
      name,
      children: Array.map(node.children, (child) => child.tag === undefined ? child : build(child))
    }
  }
  return build(root)
}
export const make = ({ glimpses = [], reading = 0, root, title, url }: {
  readonly url: string
  readonly title: string
  readonly root: Mirrored | undefined
  readonly reading?: number
  readonly glimpses?: ReadonlyArray<Glimpse<Mirrored, string>>
}): Outline => {
  const outline = { url, title, root: root === undefined ? empty : named(root) }
  const brief = Array.map(glimpses, ({ came, node, within }) => ({
    came,
    within: Array.map(within, (ref) => refOf(ref)),
    node: named(node)
  }))
  readings.set(outline, { reading, glimpses: brief })
  return outline
}

const isShare = Number.between({ minimum: 0, maximum: 1 })
/** Where on an element a point of the viewport is, as a share of its size, so that it still holds once that has changed. */
const placeOn = ({ box }: Node, point: Point): Point | undefined => {
  const [x, y] = [(point.x - box.x) / box.width, (point.y - box.y) / box.height]
  // A label is beside its field, and a made-up page has no layout, so nothing there has a size.
  return isShare(x) && isShare(y) ? { x, y } : undefined
}
/** The point of the viewport that is there on an element. */
export const pointOn = ({ box }: Node, { x, y }: Point): Point => ({
  x: box.x + x * box.width,
  y: box.y + y * box.height
})

/** An element with those it is in, the innermost first. */
export type Path = Array.NonEmptyReadonlyArray<Node>
const pathsTo = (
  node: Node,
  isMeant: (node: Node) => boolean,
  around: ReadonlyArray<Node> = []
): ReadonlyArray<Path> => {
  const path: Path = [node, ...around]
  const inside = Array.flatMap(node.children, (child) => child.tag === undefined ? [] : pathsTo(child, isMeant, path))
  return isMeant(node) ? [path, ...inside] : inside
}
export const pathTo = (root: Node, ref: Ref): Option.Option<Path> =>
  Array.head(pathsTo(root, (node) => node.ref === ref))

/** What an element is called: its name, else what it shows, else its label for the machine. */
export const nameOf = (node: Node): string => {
  const { attrs, name } = node
  const called = name || tidy(Locators.textOf(node)) || attrs["placeholder"] || attrs["title"] || attrs["data-testid"]
  return cut(called ?? "", 60)
}
export const describe = (node: Node): string => titled(node.role || node.tag, nameOf(node))

const surroundings = new Set([
  "row",
  "listitem",
  "dialog",
  "alertdialog",
  "form",
  "region",
  "navigation",
  "article",
  "group",
  "menu",
  "search"
])
/** Where a press on an element leads, or on the link or button that it is in. */
const leadsTo = (path: Path): string | undefined =>
  Option.getOrUndefined(Array.findFirst(path, ({ props }) => Option.fromUndefinedOr(props.leadsTo)))

/** What else is to be said of an element: another name or ref, the point where it is meant, or that Enter is pressed in it. */
interface Naming {
  readonly ref?: Ref
  readonly name?: string | undefined
  readonly point?: Point | undefined
  readonly isEnter?: boolean
}
/** One element in words, as acts and changes name it, or by another name than its own. The root is all of the page. */
export const elementAt = (path: Path, { isEnter = false, name, point, ref }: Naming = {}): Element => {
  const [node, ...around] = path
  const isPage = around.length === 0
  const within = Array.take(Array.filter(around, ({ role }) => surroundings.has(role)), 2)
  const leads = isEnter && node.props.enterLeadsTo || leadsTo(path)
  const at = point && placeOn(node, point)
  const isTicked = node.props.checked
  return new Element({
    ref: ref ?? node.ref,
    role: node.role || (isPage ? "page" : node.tag),
    name: name ?? (isPage ? "" : nameOf(node)),
    within: Array.join(
      Array.map(within, (outer) => titled(outer.role, cut(outer.name || tidy(Locators.textOf(outer)), 40))),
      " in "
    ),
    ...(leads !== undefined && { leadsTo: leads }),
    ...(node.props.isSecret === true && { isSecret: true }),
    ...(isTicked !== undefined && { isTicked }),
    ...(at !== undefined && { at })
  })
}

/** What a press on an element is for: the control that it is in, as a button around an icon, the field of its label, or itself. */
const pressedBy = (root: Node, path: Path): Path => {
  const around = Array.dropWhile(path, ({ role, tag }) => !controls.has(role) && role !== "option" && tag !== "label")
  if (!Array.isReadonlyArrayNonEmpty(around)) return path
  const [label] = around
  if (label.tag !== "label") return around
  const id = label.attrs["for"]
  const isField = (node: Node) =>
    id === undefined
      ? /^(input|select|textarea|button)$/.test(node.tag) && Array.contains(Locators.elements(label), node)
      : node.attrs["id"] === id
  // Several shadow roots and frames may each have such an id, so what is around the label comes first.
  const near = Array.findFirst(around, (outer) => Array.head(pathsTo(outer, isField)))
  return Option.getOrElse(Option.flatMap(near, ([field]) => pathTo(root, field.ref)), () => path)
}
/** An element for an act: named by what a press on it is for, as a guard has to know that. No element is all of the page. */
export const meant = ({ root }: Outline, ref: string | undefined, how: Naming = {}): Element => {
  const path = Option.getOrElse(ref === undefined ? Option.none() : pathTo(root, refOf(ref)), (): Path => [root])
  return elementAt(pressedBy(root, path), how)
}

const isOurs = (node: Locators.Node): node is Node => "ref" in node && "role" in node
/** Finds what is like an element that was there before. Of several inside each other, the innermost. */
export const like = (was: Element, isLike: (was: Element, now: Element) => boolean): Locators.Locator =>
  Locators.make(`${titled(was.role, was.name)}${was.within === "" ? "" : ` in ${was.within}`}`, (root) => {
    const page = isOurs(root) ? root : empty
    const ofItsKind = (node: Node) => was.role === (node === page ? "page" : node.role || node.tag)
    const paths = Array.filter(pathsTo(page, ofItsKind), (path) => isLike(was, elementAt(path)))
    const outer = new Set<Locators.Node>(Array.flatMap(paths, ([, ...around]) => around))
    const found = new Set<Locators.Node>(Array.filter(Array.map(paths, ([node]) => node), (node) => !outer.has(node)))
    return Array.filter(Locators.elements(root), (node) => found.has(node))
  })

/** The pairs of letters in a text. Two texts are as alike as they share these. */
const pairs = (text: string): ReadonlySet<string> => {
  const lower = String.toLowerCase(text)
  return new Set(text.length < 2 ? [] : Array.makeBy(text.length - 1, (i) => String.slice(lower, i, i + 2)))
}
/** Of everything on the page, what comes nearest to a description, such as `role "button", name "Send"`. */
export const closest = (outline: Outline, description: string): ReadonlyArray<string> => {
  const wanted = pairs(String.replace(description, /\b(role|name|label|text)\b|[^\p{L}\p{N} ]/gu, ""))
  const likeness = (node: Node): number => {
    const own = pairs(`${node.role} ${nameOf(node)}`)
    const same = Array.filter(own, (pair) => wanted.has(pair)).length
    return 2 * same / (own.size + wanted.size || 1)
  }
  const near = Array.filter(
    Array.map(
      Array.filter(
        Locators.elements(outline.root),
        ({ children, role }) => role !== "" || Array.every(children, ({ tag }) => tag === undefined)
      ),
      (node) => ({ words: describe(node), likeness: likeness(node) })
    ),
    ({ likeness }) => likeness > 0.35
  )
  const best = Array.sortWith(near, ({ likeness }) => likeness, Order.flip(Order.Number))
  return Array.take(Array.dedupe(Array.map(best, ({ words }) => words)), 3)
}
