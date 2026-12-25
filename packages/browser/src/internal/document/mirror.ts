/** Mirrors what a person sees in a document as plain data. Sent as source, so it uses nothing from outside itself. */
import type { Mirrored } from "../page/tree.ts"
import type { Facts } from "./facts.ts"
import type { Parts } from "./parts.ts"

export const mirror = (
  { boxOf, drawnBy, is, isDotted, isElement, isFrame, isSecret, isText, labelOf, refOf, styleOf }: Parts,
  { attrsOf, begin, isClosed, isControl, isEditor, propsOf }: Facts,
  watch: (root: Node) => void
) => {
  type Child = Mirrored["children"][number]

  /** What is inside an element as it is drawn: shadow roots, what fills their slots, and the documents of frames. */
  const inside = (e: Element): Iterable<Node> => {
    if (is(e, "slot")) {
      const given = e.assignedNodes()
      if (given.length > 0) return given
    }
    if (isFrame(e)) {
      const { contentDocument } = e
      if (contentDocument) watch(contentDocument)
      return contentDocument?.body ? [contentDocument.body] : []
    }
    if (is(e, "textarea")) return []
    if (is(e, "details") && !e.open) return [...e.children].filter((child) => is(child, "summary")).slice(0, 1)
    if (e.shadowRoot) watch(e.shadowRoot)
    return (e.shadowRoot ?? e).childNodes
  }
  /** What a style writes before or after an element, but for the signs of icon fonts. */
  const generated = (e: Element, part: string): ReadonlyArray<Child> => {
    const style = styleOf(e, part)
    if (style.visibility !== "visible" || style.display === "none") return []
    const [, content = "", spoken] = /^"(.*?)"(?: \/ "(.*)")?$/.exec(style.content) ?? []
    const text = (spoken ?? content).replace(/[\uE000-\uF8FF]/g, "")
    return text === "" ? [] : [{ text }]
  }
  const written = ({ data, parentElement }: Text): ReadonlyArray<Child> => {
    const style = parentElement ? styleOf(parentElement) : undefined
    const text = style?.whiteSpace.startsWith("pre") ? data : data.replace(/\s+/g, " ")
    if (text === "") return []
    if (parentElement && isDotted(parentElement)) return [{ text: text.replace(/\S+/g, "••••") }]
    if (style?.textTransform === "uppercase") return [{ text: text.toUpperCase() }]
    if (style?.textTransform === "lowercase") return [{ text: text.toLowerCase() }]
    const isCapital = style?.textTransform === "capitalize"
    return [{ text: isCapital ? text.replace(/(?<![\p{L}\p{N}'’])\p{L}/gu, (letter) => letter.toUpperCase()) : text }]
  }

  /** How an element stands among what is beside it: in the line, on lines of its own, or in a cell. */
  const placed = (e: Element, self: Mirrored): ReadonlyArray<Child> => {
    const { display } = styleOf(e)
    // A document without styles, as in a test, says nothing of a cell.
    if (display === "table-cell" || !display && is(e, "td", "th")) return [self, { text: "\t" }]
    return /^(inline|contents|ruby|$)/.test(display) ? [self] : [{ text: "\n" }, self, { text: "\n" }]
  }
  /** What the insides of an element take over from it: that it is transparent, or turned off. */
  interface Around {
    readonly isClear: boolean
    readonly isOff: boolean
  }
  /** What fades in once it is scrolled to is there to be read before, as all else that is out of view. */
  const isAhead = (e: Element): boolean => {
    const { height, y } = boxOf(e)
    return y >= innerHeight || y + height < 0 && y + scrollY >= 0
  }
  const self = (e: Element, isOff: boolean, children: ReadonlyArray<Child>): Mirrored => {
    const box = boxOf(drawnBy(e))
    const inView = box.width > 0 && box.height > 0 && box.x < innerWidth && box.y < innerHeight &&
      box.x + box.width > 0 && box.y + box.height > 0
    return { tag: e.localName, ref: refOf(e), attrs: attrsOf(e, isOff), props: propsOf(e), box, inView, children }
  }
  const childrenOf = (e: Element, style: CSSStyleDeclaration, around: Around): ReadonlyArray<Child> => {
    if (style.contentVisibility === "hidden" || isEditor(e) && isSecret(e)) return []
    const inner = [...inside(e)].flatMap((child) => visit(child, around))
    return around.isClear ? inner : [...generated(e, "::before"), ...inner, ...generated(e, "::after")]
  }
  const visit = (node: Node, around: Around): ReadonlyArray<Child> => {
    if (isText(node)) return around.isClear ? [] : written(node)
    if (!isElement(node) || is(node, "script", "style", "template", "noscript", "wbr")) return []
    if (is(node, "br")) return [{ text: "\n" }]
    const style = styleOf(node)
    const isDrawn = drawnBy(node) !== node
    if (style.display === "none" && !isDrawn) return []
    // Nobody sees what is transparent. But a control there takes a press, as one that shows only under the pointer.
    const isClear = !isControl(node) && (around.isClear || style.opacity === "0" && !isAhead(node))
    const isOff = around.isOff || node.hasAttribute("inert") || node.getAttribute("aria-disabled") === "true"
    // Of a closed list only the choice shows. The options are there by name, to be chosen.
    if (is(node, "option") && isClosed(node.closest("select"))) return [self(node, isOff, [])]
    const children = childrenOf(node, style, { isClear, isOff })
    if (style.visibility === "hidden" && !isDrawn || isClear && !is(node, "body")) {
      return children.filter(({ tag }) => tag !== undefined)
    }
    const chosen = isClosed(node) ? [{ text: [...node.selectedOptions].map(labelOf).join(", ") }] : []
    return placed(node, self(node, isOff, [...chosen, ...children]))
  }

  /** The document's body. */
  return (): Mirrored | undefined => {
    begin()
    const all = document.body ? visit(document.body, { isClear: false, isOff: false }) : []
    return all.find((child): child is Mirrored => child.tag !== undefined)
  }
}
