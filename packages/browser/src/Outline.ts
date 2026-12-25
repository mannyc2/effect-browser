/** What a page shows, as a tree of elements. It is plain data, so any function over the tree fits in. */
import * as Array from "effect/Array"
import { dual } from "effect/Function"
import * as String from "effect/String"
import * as Locators from "effect/ui/testing/Locator"
import { withoutSecrets } from "./internal/page/addresses.ts"
import type { Node, Outline, Text } from "./internal/page/outlineTypes.ts"
import { lines } from "./internal/page/words.ts"

export { Box, Element, Point, Ref } from "./internal/page/outlineTypes.ts"
export type { Node, Outline, Text } from "./internal/page/outlineTypes.ts"

/**
 * The outline as a model reads it: a line for each control, heading and text, with a ref on each control. Where a link leads is
 * left out: its `props.leadsTo` has that. Cut at `maxLength`, 20,000 characters unless given.
 */
export const format = (outline: Outline, options?: { readonly maxLength?: number | undefined }): string => {
  const text = Array.join(
    [`${outline.title || "Untitled"} (${withoutSecrets(outline.url)})`, ...lines(outline.root)],
    "\n"
  )
  const maxLength = options?.maxLength ?? 20_000
  return text.length > maxLength
    ? `${String.slice(text, 0, maxLength)}\n… cut here, ${text.length - maxLength} characters more`
    : text
}

/** The text the page shows, a line for each block, with table cells apart by tabs. */
export const text = (outline: Outline): string => {
  const shown = String.replace(String.replace(Locators.textOf(outline.root), / *\t */g, "\t"), / +/g, " ")
  return Array.join(Array.filter(Array.map(String.split(shown, "\n"), String.trim), String.isNonEmpty), "\n")
}

const isElement = (node: Node | Text): node is Node => node.tag !== undefined
const alone = (outline: Outline, children: ReadonlyArray<Node | Text>): Outline => ({
  ...outline,
  root: { ...outline.root, children }
})

/** Only what the viewport shows. */
export const inView = (outline: Outline): Outline => {
  const shown = (node: Node): ReadonlyArray<Node> => {
    const children = Array.flatMap(node.children, (child): ReadonlyArray<Node | Text> => {
      if (isElement(child)) return shown(child)
      return node.inView ? [child] : []
    })
    return node.inView || Array.isArrayNonEmpty(children) ? [{ ...node, children }] : []
  }
  return Array.matchLeft(shown(outline.root), {
    onEmpty: () => alone(outline, []),
    onNonEmpty: (root) => ({ ...outline, root })
  })
}

/** Only the elements a locator finds, with all they hold. */
export const only: {
  (locator: Locators.Locator): (outline: Outline) => Outline
  (outline: Outline, locator: Locators.Locator): Outline
} = /*#__PURE__*/ dual(2, (outline: Outline, locator: Locators.Locator): Outline => {
  const found = new Set(locator.all(outline.root))
  const outermost = (node: Node): ReadonlyArray<Node> =>
    found.has(node) ? [node] : Array.flatMap(Array.filter(node.children, isElement), outermost)
  return found.has(outline.root)
    ? outline
    : alone(outline, Array.flatMap(outermost(outline.root), (node) => [{ text: "\n" }, node, { text: "\n" }]))
})

/** All but the elements a locator finds. */
export const without: {
  (locator: Locators.Locator): (outline: Outline) => Outline
  (outline: Outline, locator: Locators.Locator): Outline
} = /*#__PURE__*/ dual(2, (outline: Outline, locator: Locators.Locator): Outline => {
  const found = new Set(locator.all(outline.root))
  const rest = (node: Node): Node => ({
    ...node,
    children: Array.map(
      Array.filter(node.children, (child) => !(isElement(child) && found.has(child))),
      (child) => isElement(child) ? rest(child) : child
    )
  })
  return { ...outline, root: rest(outline.root) }
})
