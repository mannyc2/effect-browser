/** What there is to know of an element by itself: its name, what it holds, where it leads. Sent as source, so it uses nothing from outside itself. */
import type { Mirrored } from "../page/tree.ts"
import type { Parts } from "./parts.ts"

type Sender = HTMLButtonElement | HTMLInputElement
/** A form on its way: the button that sends it goes along, where there is one. */
export interface Sending {
  readonly form: HTMLFormElement
  readonly by?: Sender
}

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
  // A made-up page says nothing of a list's size.
  const isClosed = (e: Element | null): e is HTMLSelectElement => is(e, "select") && !(e.multiple || e.size > 1)
  const isEditor = (e: Element) => isEditable(e) && !isEditable(e.parentElement)
  /** The role of what ARIA has none for, though a person sees a field, or something to press. */
  const roleOf = (e: Element): string | undefined => {
    if (isInput(e, /^(password|date|time|datetime-local|month|week|color)$/) || isEditor(e)) return "textbox"
    if (is(e, "select") && !isClosed(e)) return "listbox"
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
  const byText = new Map<HTMLFormElement, string | undefined>()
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
  /** The shadow roots and frames so far, by number. An id is unique in one only, and names are looked for in all of the page. */
  const trees = new WeakMap<Node, number>()
  let treeCount = 0
  /** What is added to the ids in one of them, so that they are no other's. */
  const markOf = (e: Element): string => {
    const root = e.getRootNode()
    if (root === document) return ""
    const nth = trees.get(root) ?? ++treeCount
    trees.set(root, nth)
    return `@${nth}`
  }
  const refers = /^(id|for|aria-labelledby)$/
  /** Its attributes that tell it apart. It may be in something that is turned off. */
  const attrsOf = (e: Element, isOff: boolean): Record<string, string> => {
    const role = e.getAttribute("role") ?? roleOf(e)
    const called = is(e, "option") ? labelOf(e) : unseenName(e)
    // A form with a field named `attributes` has that in place of its own.
    const own = e.getAttributeNames().filter((name) => kept.test(name) && !(called && name === "aria-labelledby"))
    const mark = own.some((name) => refers.test(name)) ? markOf(e) : ""
    const valueOf = (name: string) => {
      const value = e.getAttribute(name) ?? ""
      return refers.test(name) ? value.replace(/\S+/g, (id) => `${id}${mark}`) : value
    }
    const { parentElement: around } = e
    return {
      ...(is(e, "summary") && is(around, "details") && { "aria-expanded": `${around.open}` }),
      ...Object.fromEntries(own.map((name) => [name, valueOf(name)])),
      ...(role && { role }),
      ...(called && { "aria-label": called }),
      ...(isControl(e) && (isOff || e.matches(":disabled")) && { disabled: "" })
    }
  }
  /** The ids of an element in a shadow root or a frame as they are written, unless the page has the same one itself. */
  const idsOf = (e: Element): Mirrored["ids"] => {
    const own = ["id", "for"].flatMap((name) => {
      const id = e.getAttribute(name)
      return id === null || document.getElementById(id) ? [] : [[name, id]]
    })
    const isNamed = own.length > 0 || e.hasAttribute("aria-labelledby")
    return isNamed && markOf(e) !== "" ? Object.fromEntries(own) : undefined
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
  const isSender = (e: Element): e is Sender => isInput(e, /^(submit|image)$/) || is(e, "button") && e.type === "submit"
  const isWritten = (e: Element): boolean => isInput(e, /^(text|search|tel|url|email|password|number)$/)
  /** Whether a control can be used. A group turns off all that is in it, but for what its legend has. */
  const isOn = (e: Element) =>
    !e.matches(":disabled") && (e.closest("legend") !== null || !e.closest("fieldset[disabled]"))
  /** How a button sends its form, or Enter in a field, which presses a button of the form where it has one. */
  const sendingOf = (e: Sender): Sending | undefined => {
    const { form } = e
    if (!form) return undefined
    // `elements` leaves out the pictures that send it.
    const fields = [...form.elements, ...form.querySelectorAll("input[type=image]")]
    const inOrder = (a: Element, b: Element) => a.compareDocumentPosition(b) & 2 ? 1 : -1
    const senders = isSender(e) ? [e] : fields.filter(isSender).toSorted(inOrder)
    // Where a text is written Enter takes the first button only, elsewhere the first that is on.
    const by = isWritten(e) ? senders[0] : senders.find(isOn)
    if (by) return isOn(by) ? { form, by } : undefined
    // Without a button, Enter sends no form that has several texts to write.
    return isWritten(e) && fields.filter(isWritten).length === 1 ? { form } : undefined
  }
  /** What a form says of how it is sent, unless the button that sends it says so itself. */
  const told = ({ by, form }: Sending, what: "action" | "enctype" | "method" | "target"): string =>
    by?.getAttribute(`form${what}`) ?? form.getAttribute(what) ?? ""
  /** Where a form is sent. One of a dialog only closes that. */
  const addressFor = (sending: Sending): string | undefined => {
    if (/^dialog$/i.test(told(sending, "method"))) return undefined
    // The page's own place on it changes as it is read, and says nothing of where this leads.
    const here = sending.form.ownerDocument.URL.replace(/#.*$/s, "")
    return addressOf(sending.form, told(sending, "action") || here)
  }
  const sentTo = (e: Sender): string | undefined => {
    const sending = sendingOf(e)
    return sending && addressFor(sending)
  }
  /** Enter does the same in each text of a form, and the same in all else that it has. */
  const enterIn = (field: HTMLInputElement, { form } = field): string | undefined => {
    const known = isWritten(field) ? byText : byEnter
    if (form && !known.has(form)) known.set(form, sentTo(field))
    return form ? known.get(form) : undefined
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
      byText.clear()
      byEnter.clear()
    },
    isEditor,
    isControl,
    isClosed,
    isSender,
    isWritten,
    isOn,
    sendingOf,
    told,
    addressFor,
    attrsOf,
    idsOf,
    propsOf: (e: Element): Mirrored["props"] => ({ ...held(e), ...leadOf(e) })
  }
}
export type Facts = ReturnType<typeof facts>
