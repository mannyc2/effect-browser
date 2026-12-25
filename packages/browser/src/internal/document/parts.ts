/** What the parts of our script share. Sent as source, so it uses nothing from outside itself. */
import type { Box } from "../page/outlineTypes.ts"

export const parts = () => {
  const refs = new WeakMap<Element, string>()
  const elements = new Map<string, WeakRef<Element>>()
  let last = 0

  /** Also right for an element of another document, which `instanceof` isn't. */
  const is = <K extends keyof HTMLElementTagNameMap>(
    node: Node | null | undefined,
    ...tags: ReadonlyArray<K>
  ): node is HTMLElementTagNameMap[K] =>
    node !== null && node !== undefined && "localName" in node && tags.some((tag) => tag === node.localName)
  /** An iframe, or one frame of a frameset, which is like it in all that matters here. */
  const isFrame = (node: Node): node is HTMLIFrameElement =>
    "localName" in node && (node.localName === "iframe" || node.localName === "frame")
  const isInput = (node: Node | null | undefined, types: RegExp): node is HTMLInputElement =>
    is(node, "input") && types.test(node.type)
  const isElement = (node: Node): node is Element => node.nodeType === 1
  const isText = (node: Node): node is Text => node.nodeType === 3
  /** A document, or the insides of an element that has a tree of its own. */
  const isRoot = (node: Node): node is Document | ShadowRoot => "activeElement" in node
  const isEditable = (node: Node | null): boolean =>
    node !== null && "isContentEditable" in node && node.isContentEditable === true
  const canFill = (e: Element): boolean =>
    isEditable(e) || is(e, "textarea") ||
    is(e, "input") && !isInput(e, /^(checkbox|radio|file|button|submit|reset|image|hidden)$/)
  const parentOf = (node: Node): Node | null =>
    (isElement(node) ? node.assignedSlot : null) ?? node.parentNode ??
      (isRoot(node) && "host" in node ? node.host : null)
  const holds = (outer: Element, inner: Node | null): boolean => {
    for (let node = inner; node; node = parentOf(node)) if (node === outer) return true
    return false
  }
  const textIn = (e: Element): string => "innerText" in e && typeof e.innerText === "string" ? e.innerText : ""

  /** What a field has in common with one that a page puts in its place. An id is often a new one then. */
  const knownBy = (e: Element): string => {
    const labels = is(e, "input", "textarea") ? [...e.labels ?? []].map(({ textContent }) => textContent) : []
    const names = ["type", "name", "placeholder", "aria-label"].map((name) => e.getAttribute(name))
    return [e.localName, ...names, ...labels].join("\n")
  }
  /** Whether there are fields known by the same words in a tree, and if so, whether one of them holds anything. */
  const fieldsLike = (known: string, root: Document | ShadowRoot): "none" | "empty" | "filled" => {
    const all = [...root.querySelectorAll("input, textarea, [contenteditable]")]
    const alike = all.filter((e) => canFill(e) && knownBy(e) === known)
    if (alike.length === 0) return "none"
    return alike.some((e) => (is(e, "input", "textarea") ? e.value : textIn(e).trim()) !== "") ? "filled" : "empty"
  }

  const styleOf = (e: Element, part?: string) => (e.ownerDocument.defaultView ?? window).getComputedStyle(e, part)
  /** Of a control drawn by its label, such as a hidden checkbox, the label. */
  const drawnBy = (e: Element): Element => {
    if (!isInput(e, /^(checkbox|radio|file)$/)) return e
    const box = e.getBoundingClientRect()
    const style = styleOf(e)
    if (box.width > 1 && box.height > 1 && style.visibility === "visible" && style.opacity !== "0") return e
    return [...e.labels ?? []].find((label) => label.getBoundingClientRect().height > 1) ?? e
  }
  /** Where the document of an element lies in the viewport of the page, and how many times a style enlarges its frame. */
  const offset = (e: Element): readonly [x: number, y: number, by: number] => {
    const frame = e.ownerDocument.defaultView?.frameElement
    if (!frame || e.ownerDocument === document) return [0, 0, 1]
    const { width, x, y } = boxOf(frame)
    const by = "offsetWidth" in frame && Number(frame.offsetWidth) > 0 ? width / Number(frame.offsetWidth) : 1
    return [x + by * frame.clientLeft, y + by * frame.clientTop, by]
  }
  const boxOf = (e: Element, { height, width, x, y }: DOMRect = e.getBoundingClientRect()): Box => {
    const [dx, dy, by] = offset(e)
    return { x: dx + by * x, y: dy + by * y, width: by * width, height: by * height }
  }

  /** Controls that a space or a line break presses. */
  const pressed =
    "button, summary, a[href], select, input, [role=button], [role=link], [role=checkbox], [role=radio], " +
    "[role=switch], [role=tab], [role=option], [role^=menuitem]"
  /** The control inside of an element that something there is, or is in. */
  const controlIn = (outer: Element, inner: Node): Element | undefined => {
    for (let node: Node | null = inner; node && node !== outer; node = parentOf(node)) {
      if (isElement(node) && node.matches(pressed)) return node
    }
    return undefined
  }

  const secrets = new WeakSet<Element>()
  const forSecrets = /(^|\s)(current-password|new-password|one-time-code|cc-(number|csc|exp(-month|-year)?))(\s|$)/i
  /** Whether a style shows dots for its text. */
  const isDotted = (e: Element) => !/^(none)?$/.test(styleOf(e).getPropertyValue("-webkit-text-security"))
  /** Whether it is a field for a password, a card or a code. Once it is it stays one, though a page may show what it holds. */
  const isSecret = (e: Element): boolean => {
    if (isInput(e, /^password$/) || forSecrets.test(e.getAttribute("autocomplete") ?? "") || isDotted(e)) secrets.add(e)
    return secrets.has(e)
  }

  const labelOf = (option: HTMLOptionElement): string => (option.label || option.text).trim()

  return {
    is,
    isFrame,
    isInput,
    isElement,
    isText,
    isRoot,
    isEditable,
    canFill,
    parentOf,
    holds,
    textIn,
    knownBy,
    fieldsLike,
    styleOf,
    drawnBy,
    boxOf,
    pressed,
    controlIn,
    /** The document in a frame, and the point of it that is at a point of the page. */
    within: (frame: HTMLIFrameElement, x: number, y: number): readonly [Document | null, number, number] => {
      const inner = frame.contentDocument
      const [dx, dy, by] = inner?.documentElement ? offset(inner.documentElement) : [0, 0, 1]
      return [inner, (x - dx) / by, (y - dy) / by]
    },
    isDotted,
    isSecret,
    /** The fields that held a secret once. */
    secrets,
    labelOf,
    /** What is chosen in a list, in words. A made-up page's `selectedOptions` stay what they were when first asked for. */
    chosenIn: (list: HTMLSelectElement): string =>
      [...list.options].filter(({ selected }) => selected).map(labelOf).join(", "),
    element: (ref: string): Element | undefined => elements.get(ref)?.deref(),
    refOf: (e: Element): string => {
      const ref = refs.get(e) ?? `e${++last}`
      if (!refs.has(e)) {
        refs.set(e, ref)
        elements.set(ref, new WeakRef(e))
      }
      return ref
    },
    /** The number of the last element named, here or in the documents before. */
    lastRef: (known = 0): number => last = Math.max(last, known)
  }
}
export type Parts = ReturnType<typeof parts>
