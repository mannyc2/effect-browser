/** Mirrors what a person sees in a document as plain data. Sent as source, so it uses nothing from outside itself. */
import type { Mirrored } from "../page/tree.ts"
import type { Facts } from "./facts.ts"
import type { Parts } from "./parts.ts"

export const mirror = (
  { boxOf, drawnBy, is, isDotted, isElement, isFrame, isSecret, isText, labelOf, refOf, styleOf }: Parts,
  { attrsOf, begin, idsOf, isClosed, isControl, isEditor, propsOf }: Facts,
  watch: (root: Node) => void
) => {
  type Child = Mirrored["children"][number]
  /** The elements that showed something when the page was last read, or when one was looked at by itself since. */
  let known = new WeakSet<Element>()
  /** What a page can change without a word to our script, each with how it was when it was last read. */
  let silent: Array<readonly [look: () => unknown, was: unknown]> = []
  const note = (look: () => unknown) => silent.push([look, look()])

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
    // A component may draw itself later, once its script is there.
    else if (e.localName.includes("-")) note(() => e.shadowRoot)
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
  /** What the insides of an element take over from it: that it is transparent, turned off, or looked at by itself. */
  interface Around {
    readonly isClear: boolean
    readonly isOff: boolean
    readonly isAlone: boolean
  }
  /** What fades in once it is scrolled to is there to be read before, as all else that is out of view. */
  const isAhead = (e: Element): boolean => {
    const { height, y } = boxOf(e)
    return y >= innerHeight || y + height < 0 && y + scrollY >= 0
  }
  const self = (e: Element, { isAlone, isOff }: Around, children: ReadonlyArray<Child>): Mirrored => {
    if (children.some((child) => child.tag !== undefined || child.text.trim() !== "")) known.add(e)
    if (is(e, "input", "select", "textarea")) note(() => `${is(e, "input") && e.checked} ${e.value}`)
    const box = boxOf(drawnBy(e))
    const inView = box.width > 0 && box.height > 0 && box.x < innerWidth && box.y < innerHeight &&
      box.x + box.width > 0 && box.y + box.height > 0
    const ref = isAlone ? "e0" : refOf(e)
    const attrs = attrsOf(e, isOff)
    return { tag: e.localName, ref, attrs, ids: idsOf(e), props: propsOf(e), box, inView, children }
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
    // What is in a frame doesn't know that the frame is hidden.
    if (isFrame(node) && style.visibility === "hidden") return []
    // Nobody sees what is transparent. But a control there takes a press, as one that shows only under the pointer.
    const isClear = !isControl(node) && (around.isClear || style.opacity === "0" && !isAhead(node))
    // A script may fade it in with no more said of it than of how it looks.
    if (isClear && !around.isClear) note(() => styleOf(node).opacity === "0")
    const isOff = around.isOff || node.hasAttribute("inert") || node.getAttribute("aria-disabled") === "true"
    const within: Around = { isClear, isOff, isAlone: around.isAlone }
    // Of a closed list only the choice shows. The options are there by name, to be chosen.
    if (is(node, "option") && isClosed(node.closest("select"))) return [self(node, within, [])]
    const children = childrenOf(node, style, within)
    if (style.visibility === "hidden" && !isDrawn || isClear && !is(node, "body")) {
      return children.filter(({ tag }) => tag !== undefined)
    }
    const chosen = isClosed(node) ? [{ text: [...node.selectedOptions].map(labelOf).join(", ") }] : []
    return placed(node, self(node, within, [...chosen, ...children]))
  }

  const first = (e: Element, isAlone: boolean) =>
    visit(e, { isClear: false, isOff: false, isAlone }).find((child): child is Mirrored => child.tag !== undefined)
  return {
    /** The document's body. */
    page: (): Mirrored | undefined => {
      begin()
      known = new WeakSet()
      silent = []
      return document.body ? first(document.body, false) : undefined
    },
    /** One element, if a person sees it. It gets no ref, as only a reading knows which ones the other tabs have used. */
    alone: (e: Element): Mirrored | undefined => {
      if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return undefined
      begin()
      return first(e, true)
    },
    isKnown: (e: Element): boolean => known.has(e),
    /** Whether something is other than it was read, of which the page says nothing. */
    isStale: (): boolean => silent.some(([look, was]) => look() !== was)
  }
}
export type Mirror = ReturnType<typeof mirror>
