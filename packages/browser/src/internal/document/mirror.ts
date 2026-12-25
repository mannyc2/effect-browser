/** Mirrors what a person sees in a document as plain data. Sent as source, so it uses nothing from outside itself. */
import type { Mirrored } from "../page/tree.ts"
import type { Parts } from "./parts.ts"

export const mirror = (
  { boxOf, drawnBy, is, isEditable, isFrame, isElement, isInput, isSecret, isText, labelOf, refOf, styleOf, textIn }:
    Parts,
  watch: (root: Node) => void
) => {
  type Child = Mirrored["children"][number]
  const kept =
    /^(id|for|role|type|href|action|alt|placeholder|title|name|scope|disabled|readonly|open|data-testid|aria-.+)$/
  let labelling = new Set<string>()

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
    if (style?.textTransform === "uppercase") return [{ text: text.toUpperCase() }]
    return [{ text: style?.textTransform === "lowercase" ? text.toLowerCase() : text }]
  }

  const isEditor = (e: Element) => isEditable(e) && !isEditable(e.parentElement)
  /** The role of a field that ARIA has none for, though a person sees a field. */
  const roleOf = (e: Element): string | undefined => {
    if (isInput(e, /^(password|date|time|datetime-local|month|week|color)$/) || isEditor(e)) return "textbox"
    return isInput(e, /^file$/) ? "button" : undefined
  }
  const attrsOf = (e: Element): Record<string, string> => {
    const own = [...e.attributes].filter(({ name }) => kept.test(name)).map(({ name, value }) => [name, value])
    const role = e.getAttribute("role") ?? roleOf(e)
    return { ...Object.fromEntries(own), ...(role && { role }) }
  }
  const holding = (e: Element, value: string): Mirrored["props"] =>
    isSecret(e) ? { value: value && "••••", isSecret: true } : { value }
  const propsOf = (e: Element): Mirrored["props"] => {
    if (is(e, "select")) return holding(e, [...e.selectedOptions].map(labelOf).join(", "))
    if (isInput(e, /^(checkbox|radio)$/)) return { value: e.value, checked: e.checked }
    if (is(e, "input", "textarea")) return holding(e, e.value)
    return isEditor(e) ? holding(e, textIn(e)) : {}
  }

  const addressOf = (e: Element, written: string): string =>
    URL.canParse(written, e.baseURI) ? new URL(written, e.baseURI).href : written
  const isSender = (e: Element): e is HTMLButtonElement | HTMLInputElement =>
    isInput(e, /^(submit|image)$/) || is(e, "button") && e.type === "submit"
  /** Where the form of a button or a field is sent: by that button, or by Enter in the field, which presses the first one. */
  const sentTo = (e: HTMLButtonElement | HTMLInputElement): string | undefined => {
    const { form } = e
    if (!form) return undefined
    const all = [...form.elements]
    const by = isSender(e) ? e : all.find(isSender)
    // Without a button, Enter sends no form that has several fields to write in.
    const isWritten = (e: Element) => isInput(e, /^(text|search|tel|url|email|password|number|date.*|time|month|week)$/)
    if (by ? by.disabled : all.filter(isWritten).length > 1) return undefined
    if (/^dialog$/i.test(by?.getAttribute("formmethod") ?? form.getAttribute("method") ?? "")) return undefined
    return addressOf(e, by?.getAttribute("formaction") || form.getAttribute("action") || e.ownerDocument.URL)
  }
  const leadOf = (e: Element): Mirrored["props"] => {
    if (is(e, "a", "area") && e.hasAttribute("href")) return { leadsTo: addressOf(e, e.getAttribute("href") ?? "") }
    const to = isSender(e) || isInput(e, /^(?!button|reset|file|hidden)/) ? sentTo(e) : undefined
    if (to === undefined) return {}
    return isSender(e) ? { leadsTo: to } : { enterLeadsTo: to }
  }

  /** How an element stands among what is beside it: in the line, on lines of its own, or in a cell. */
  const placed = (self: Mirrored, display: string): ReadonlyArray<Child> => {
    if (display === "table-cell") return [self, { text: "\t" }]
    return /^(inline|contents|ruby|$)/.test(display) ? [self] : [{ text: "\n" }, self, { text: "\n" }]
  }
  const visit = (node: Node): ReadonlyArray<Child> => {
    if (isText(node)) return written(node)
    if (!isElement(node) || is(node, "script", "style", "template", "noscript")) return []
    if (is(node, "br")) return [{ text: "\n" }]
    const style = styleOf(node)
    const by = drawnBy(node)
    const box = boxOf(by)
    if (style.display === "none" && by === node) {
      if (!labelling.has(node.id)) return []
      const attrs = { ...attrsOf(node), hidden: "" }
      const children = [{ text: node.textContent ?? "" }]
      return [{ tag: node.localName, ref: refOf(node), attrs, props: {}, box, inView: false, children }]
    }
    const children = [
      ...generated(node, "::before"),
      ...[...inside(node)].flatMap(visit),
      ...generated(node, "::after")
    ]
    if (style.visibility === "hidden" && by === node) return children.filter(({ tag }) => tag !== undefined)
    const inView = box.width > 0 && box.height > 0 && box.x < innerWidth && box.y < innerHeight &&
      box.x + box.width > 0 && box.y + box.height > 0
    // A document without styles, as in a test, says nothing of a cell.
    const display = style.display || (is(node, "td", "th") ? "table-cell" : "")
    const props = { ...propsOf(node), ...leadOf(node) }
    return placed(
      { tag: node.localName, ref: refOf(node), attrs: attrsOf(node), props, box, inView, children },
      display
    )
  }

  /** The document's body, and what labels something there though it doesn't show itself. */
  return (): Mirrored | undefined => {
    const labelled = [...document.querySelectorAll("[aria-labelledby]")]
    labelling = new Set(labelled.flatMap((e) => (e.getAttribute("aria-labelledby") ?? "").split(/\s+/)))
    const all = document.body ? visit(document.body) : []
    return all.find((child): child is Mirrored => child.tag !== undefined)
  }
}
