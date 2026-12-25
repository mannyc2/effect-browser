/** The outline of what a page mirrors, and its elements in words. */
import * as Array from "effect/Array"
import * as Brand from "effect/Brand"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as Locators from "effect/ui/testing/Locator"
import { Element, type Node, type Outline, type Point, type Ref, type Text } from "./outlineTypes.ts"
import { cut, tidy, titled } from "./text.ts"

/** An element as the page's mirror gives it: all of a `Node` but what only the whole tree tells. */
export interface Mirrored extends Locators.Node {
  readonly tag: string
  readonly ref: string
  readonly attrs: Record<string, string>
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

/** Adds what only the whole tree tells: every element's role and accessible name. */
export const make = (
  { root, title, url }: { readonly url: string; readonly title: string; readonly root: Mirrored | undefined }
): Outline => {
  if (root === undefined) return { url, title, root: empty }
  const known = new Map(Array.map(HtmlLocator.accessibleElements(root), (element) => [element.node, element]))
  const build = (node: Mirrored): Node => {
    const { name = "", role = "" } = known.get(node) ?? {}
    return {
      ...node,
      ref: refOf(node.ref),
      role,
      name,
      children: Array.map(node.children, (child) => child.tag === undefined ? child : build(child))
    }
  }
  return { url, title, root: build(root) }
}

/** Where on an element a point of the viewport is, as a share of its size, so that it still holds once that has changed. */
const placeOn = ({ box }: Node, { x, y }: Point): Point => ({ x: (x - box.x) / box.width, y: (y - box.y) / box.height })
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
/** Where a click leads: a link's address, or where the form of a button is sent. */
const leadsTo = (path: Path, url: string): string | undefined => {
  const attr = (tag: string, name: string) =>
    Array.findFirst(path, (node) => node.tag === tag ? Option.fromUndefinedOr(node.attrs[name]) : Option.none())
  const [node] = path
  return attr("a", "href").pipe(
    Option.orElse(() =>
      node.role === "button" && node.attrs["type"] !== "button" ? attr("form", "action") : Option.none()
    ),
    Option.flatMap((to) => Result.getSuccess(Url.fromString(to, url))),
    Option.map(({ href }) => href),
    Option.getOrUndefined
  )
}

/** What else an element can be known by: another name, or the point where it is meant. */
interface Naming {
  readonly name?: string | undefined
  readonly point?: Point | undefined
}
/** Whether a box is ticked, and nothing where it is no box: Effect's `HtmlLocator.checked` says `false` of any input. */
export const ticked = ({ attrs, props }: Node): boolean | undefined =>
  props.checked ?? (attrs["aria-checked"] === undefined ? undefined : attrs["aria-checked"] === "true")

/** One element in words, as acts and changes name it, or by another name than its own. The root is all of the page. */
export const elementAt = (path: Path, url: string, { name, point }: Naming = {}): Element => {
  const [node, ...around] = path
  const isPage = around.length === 0
  const within = Array.take(Array.filter(around, ({ role }) => surroundings.has(role)), 2)
  const leads = leadsTo(path, url)
  const isTicked = ticked(node)
  return new Element({
    ref: node.ref,
    role: node.role || (isPage ? "page" : node.tag),
    name: name ?? (isPage ? "" : nameOf(node)),
    within: Array.join(
      Array.map(within, (outer) => titled(outer.role, cut(outer.name || tidy(Locators.textOf(outer)), 40))),
      " in "
    ),
    ...(leads !== undefined && { leadsTo: leads }),
    ...(node.props.isSecret === true && { isSecret: true }),
    ...(isTicked !== undefined && { isTicked }),
    // A made-up page has no layout, so nothing there has a size.
    ...(point !== undefined && node.box.width > 0 && node.box.height > 0 && { at: placeOn(node, point) })
  })
}

const isOurs = (node: Locators.Node): node is Node => "ref" in node && "role" in node
/** Finds what is like an element that was there before. Of several inside each other, the innermost. */
export const like = (was: Element, isLike: (was: Element, now: Element) => boolean): Locators.Locator =>
  Locators.make(`${titled(was.role, was.name)}${was.within === "" ? "" : ` in ${was.within}`}`, (root) => {
    const page = isOurs(root) ? root : empty
    const ofItsKind = (node: Node) => was.role === (node === page ? "page" : node.role || node.tag)
    const paths = Array.filter(pathsTo(page, ofItsKind), (path) => isLike(was, elementAt(path, "")))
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
