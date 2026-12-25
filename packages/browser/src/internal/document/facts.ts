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
  const isClosed = (e: Element | null): e is HTMLSelectElement => is(e, "select") && !e.multiple && e.size <= 1
  const isEditor = (e: Element) => isEditable(e) && !isEditable(e.parentElement)
  /** The role of what ARIA has none for, though a person sees a field, or something to press. */
  const roleOf = (e: Element): string | undefined => {
    if (isInput(e, /^(password|date|time|datetime-local|month|week|color)$/) || isEditor(e)) return "textbox"
    if (is(e, "select") && (e.multiple || e.size > 1)) return "listbox"
    return isInput(e, /^file$/) || is(e, "summary") ? "button" : undefined
  }
  const isHidden = (e: Element): boolean => {
    for (let node: Node | null = e; node; node = parentOf(node)) {
      if (isElement(node) && styleOf(node).display === "none") return true
    }
    return false
  }
  /** What names an element where that doesn't show itself, so that nothing else here has it. */
  const unseenName = (e: Element): string | undefined => {
    const root = e.getRootNode()
    const ids = e.getAttribute("aria-labelledby")?.split(/\s+/) ?? []
    const naming = ids.flatMap((id) => isRoot(root) && id !== "" ? root.getElementById(id) ?? [] : [])
    const labels = naming.length === 0 && is(e, "input", "select", "textarea") ? [...e.labels ?? []] : naming
    if (labels.length === 0 || e.hasAttribute("aria-label") || !labels.every(isHidden)) return undefined
    return labels.map(({ textContent }) => textContent).join(" ")
  }
  /** Its attributes that tell it apart. It may be in something that is turned off. */
  const attrsOf = (e: Element, isOff: boolean): Record<string, string> => {
    const own = [...e.attributes].filter(({ name }) => kept.test(name)).map(({ name, value }) => [name, value])
    const role = e.getAttribute("role") ?? roleOf(e)
    const name = is(e, "option") ? labelOf(e) : unseenName(e)
    const { parentElement: around } = e
    return {
      ...(is(e, "summary") && is(around, "details") && { "aria-expanded": `${around.open}` }),
      ...Object.fromEntries(own),
      ...(role && { role }),
      ...(name && { "aria-label": name }),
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
  const isSender = (e: Element): e is Sender =>
    isInput(e, /^(submit|image)$/) || is(e, "button") && e.type === "submit"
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
    return addressOf(sending.form, told(sending, "action") || sending.form.ownerDocument.URL)
  }
  const leadOf = (e: Element): Mirrored["props"] => {
    if (is(e, "a", "area") && e.hasAttribute("href")) return { leadsTo: addressOf(e, e.getAttribute("href") ?? "") }
    const sending = isSender(e) || isInput(e, /^(?!button|reset|file|hidden)/) ? sendingOf(e) : undefined
    const to = sending && addressFor(sending)
    if (to === undefined) return {}
    return isSender(e) ? { leadsTo: to } : { enterLeadsTo: to }
  }

  return {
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
    propsOf: (e: Element): Mirrored["props"] => ({ ...held(e), ...leadOf(e) })
  }
}
export type Facts = ReturnType<typeof facts>
