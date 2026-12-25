/** What there is to know of an element by itself: its name, what it holds, where it leads. Sent as source, so it uses nothing from outside itself. */
import type { Mirrored } from "../page/tree.ts"
import type { Parts } from "./parts.ts"

export const facts = (
  {
    is,
    isEditable,
    isElement,
    isInput,
    isRoot,
    isSecret,
    labelOf,
    parentOf,
    pressed,
    styleOf,
    textIn
  }: Parts
) => {
  const kept =
    /^(id|for|role|type|href|action|alt|placeholder|title|name|scope|disabled|readonly|open|data-testid|aria-.+)$/
  const isControl = (e: Element) =>
    (e.hasAttribute("role") || /^(button|summary|a|select|input|textarea)$/.test(e.localName)) &&
    (e.matches(pressed) || is(e, "textarea"))
  const isClosed = (e: Element | null): e is HTMLSelectElement => is(e, "select") && !e.multiple && e.size <= 1
  const isEditor = (e: Element) => isEditable(e) && !isEditable(e.parentElement)
  /** The role of what ARIA has none for, though a person sees a field, or something to press. */
  const roleOf = (e: Element): string | undefined => {
    if (isInput(e, /^(password|date|time|datetime-local|month|week|color)$/) || isEditor(e)) return "textbox"
    if (is(e, "select") && (e.multiple || e.size > 1)) return "listbox"
    return isInput(e, /^file$/) || is(e, "summary") ? "button" : undefined
  }
  const isHidden = (e: Element): boolean => {
    if (styleOf(e).visibility === "hidden") return true
    for (let node: Node | null = e; node; node = parentOf(node)) {
      if (isElement(node) && (styleOf(node).display === "none" || styleOf(node).opacity === "0")) return true
    }
    return false
  }
  // What is found out once for each reading, as Chrome would go through all of the page again for each of its fields.
  const labels = new Map<Node, Map<string, Array<Element>>>()
  const byEnter = new Map<HTMLFormElement, string | undefined>()
  const labelsOf = (e: Element, root: Document | ShadowRoot): ReadonlyArray<Element> => {
    // A label around it shows as it does.
    if (!is(e, "input", "select", "textarea") || e.id === "" || e.closest("label")) return []
    const all = labels.get(root) ??
      Map.groupBy(root.querySelectorAll("label[for]"), (label) => label.getAttribute("for") ?? "")
    labels.set(root, all)
    return all.get(e.id) ?? []
  }
  /** What names an element where some of that doesn't show itself, so that nothing else here has it whole. */
  const unseenName = (e: Element): string | undefined => {
    if (e.hasAttribute("aria-label")) return undefined
    const root = e.getRootNode()
    if (!isRoot(root)) return undefined
    const ids = e.getAttribute("aria-labelledby")?.split(/\s+/) ?? []
    const named = ids.flatMap((id) => id === "" ? [] : root.getElementById(id) ?? [])
    const naming = named.length > 0 ? named : labelsOf(e, root)
    if (naming.length === 0 || !naming.some(isHidden)) return undefined
    return naming.map(({ textContent }) => textContent).join(" ")
  }
  /** Its attributes that tell it apart. It may be in something that is turned off. */
  const attrsOf = (e: Element, isOff: boolean): Record<string, string> => {
    const role = e.getAttribute("role") ?? roleOf(e)
    const called = is(e, "option") ? labelOf(e) : unseenName(e)
    const own = [...e.attributes].filter(({ name }) => kept.test(name) && !(called && name === "aria-labelledby"))
    const { parentElement: around } = e
    return {
      ...(is(e, "summary") && is(around, "details") && { "aria-expanded": `${around.open}` }),
      ...Object.fromEntries(own.map(({ name, value }) => [name, value])),
      ...(role && { role }),
      ...(called && { "aria-label": called }),
      ...(isControl(e) && (isOff || e.matches(":disabled")) && { disabled: "" })
    }
  }
  const holding = (e: Element, value: string): Mirrored["props"] =>
    isSecret(e) ? { value: value && "••••", isSecret: true } : { value }
  const held = (e: Element): Mirrored["props"] => {
    if (is(e, "select")) return holding(e, [...e.selectedOptions].map(labelOf).join(", "))
    if (isInput(e, /^(checkbox|radio)$/)) return { value: e.value, checked: e.checked }
    if (is(e, "input", "textarea")) return holding(e, e.value)
    if (isEditor(e)) return holding(e, textIn(e))
    const isOn = e.getAttribute("aria-checked")
    return isOn === null ? {} : { checked: isOn === "true" }
  }

  const addressOf = (e: Element, written: string): string =>
    URL.canParse(written, e.baseURI) ? new URL(written, e.baseURI).href : written
  const isSender = (e: Element): e is HTMLButtonElement | HTMLInputElement =>
    isInput(e, /^(submit|image)$/) || is(e, "button") && e.type === "submit"
  /** Where the form of a button or a field is sent: by that button, or by Enter in the field, which presses the first one. */
  const sentTo = (e: HTMLButtonElement | HTMLInputElement): string | undefined => {
    const { form } = e
    if (!form) return undefined
    const by = isSender(e) ? e : [...form.elements].find(isSender)
    // Without a button, Enter sends no form that has several fields to write in.
    const isWritten = (e: Element) => isInput(e, /^(text|search|tel|url|email|password|number|date.*|time|month|week)$/)
    if (by ? by.disabled : [...form.elements].filter(isWritten).length > 1) return undefined
    if (/^dialog$/i.test(by?.getAttribute("formmethod") ?? form.getAttribute("method") ?? "")) return undefined
    // The page's own place on it changes as it is read, and says nothing of where this leads.
    const here = e.ownerDocument.URL.replace(/#.*$/s, "")
    return addressOf(e, by?.getAttribute("formaction") || form.getAttribute("action") || here)
  }
  const enterIn = (field: HTMLInputElement, { form } = field): string | undefined => {
    if (form && !byEnter.has(form)) byEnter.set(form, sentTo(field))
    return form ? byEnter.get(form) : undefined
  }
  const leadOf = (e: Element): Mirrored["props"] => {
    if (is(e, "a", "area") && e.hasAttribute("href")) return { leadsTo: addressOf(e, e.getAttribute("href") ?? "") }
    if (isSender(e)) {
      const to = sentTo(e)
      return to === undefined ? {} : { leadsTo: to }
    }
    const to = isInput(e, /^(?!button|reset|file|hidden)/) ? enterIn(e) : undefined
    return to === undefined ? {} : { enterLeadsTo: to }
  }

  return {
    /** The page may have changed since the last reading. */
    begin: () => {
      labels.clear()
      byEnter.clear()
    },
    isEditor,
    isControl,
    isClosed,
    attrsOf,
    propsOf: (e: Element): Mirrored["props"] => ({ ...held(e), ...leadOf(e) })
  }
}
export type Facts = ReturnType<typeof facts>
