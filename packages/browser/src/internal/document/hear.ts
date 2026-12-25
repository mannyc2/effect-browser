/** Hears in a page what becomes of an input. Sent as source, so it uses nothing from outside itself. */
import type { Arrival } from "./documentTypes.ts"
import type { Parts } from "./parts.ts"

/** The element that a press is for, and what the press will hit there, as that may be right around it. */
interface Aim {
  readonly element: Element
  readonly hit: Element
  /** Whether what is pressed is let go at once. */
  readonly isShort: boolean
}

export const hear = ({ canFill, holds, is, isFrame, isRoot, secrets, textIn }: Parts) => {
  const isElement = (target: EventTarget | undefined): target is Element => target !== undefined && "closest" in target
  let arrival: Arrival = "came"
  /** The next press, what it got `down` on, and whether that `lasted`: it was there still when a field had lost the cursor. */
  let press: (Aim & { readonly at: number; down?: Element; lasted?: boolean }) | undefined
  /** What a text goes to, and the tree it was in and what it was `known` by then. */
  let field: { readonly element: Element; readonly known: string; readonly root: Node } | undefined
  /** Whether the text is a secret, so that each field that gets some of it is one for secrets. */
  let isSecret = false

  const come = (event: Event) => {
    if (arrival === "lost") arrival = "came"
    const [got] = event.composedPath()
    if (isSecret && event.type === "beforeinput" && isElement(got)) secrets.add(got)
  }
  /**
   * Waits until the release of a press is there too, so that the page gets both in one go. Or it could draw what is pressed
   * anew between them, and Chrome makes no click of that. It mostly is there already, unless the line or the computer is slow.
   */
  const awaitRelease = () => {
    const input: { readonly isInputPending: () => boolean } | undefined = Reflect.get(navigator, "scheduling")
    const from = performance.now()
    while (input && !input.isInputPending() && performance.now() - from < 1000);
  }
  /**
   * Keeps a press from the page that would get to another element, as the page has just moved the one it is for. So it can
   * be tried again. One that begins a second later is another's, such as of a person who looks on.
   */
  const keep = (event: Event) => {
    if (!press || !event.isTrusted) return
    const isStart = event.type === "pointerdown"
    if (isStart && event.timeStamp > press.at + 1000) press = undefined
    else if (isStart && press.isShort) awaitRelease()
    if (!press) return
    const [got] = event.composedPath()
    const isRight = isElement(got) && (got === press.hit || holds(press.element, got))
    if (!press.down && (arrival === "strayed" || !isRight)) {
      arrival = "strayed"
      event.preventDefault()
      event.stopImmediatePropagation()
    } else if (isStart && isElement(got)) {
      // The second one of a double-click has its own, as the page may have drawn anew what was clicked.
      press.down = got
      press.lasted = false
    }
  }
  /** A page may put another in place of what is pressed because a field lost the cursor by it. No click comes of that. */
  const watch = ({ type }: Event) => {
    if (!press?.down) return
    if (type === "blur") press.lasted ||= press.down.isConnected
    else if (press.lasted && !press.down.isConnected) arrival = "cut"
  }
  const listen = (view: Window | null) => {
    for (const type of ["mousemove", "pointerdown", "keydown", "beforeinput"]) {
      view?.addEventListener(type, come, { capture: true, passive: true })
    }
    for (
      const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick", "auxclick", "contextmenu"]
    ) {
      view?.addEventListener(type, keep, { capture: true })
    }
    for (const type of ["blur", "pointerup"]) view?.addEventListener(type, watch, { capture: true, passive: true })
  }
  listen(window) // before the page's own scripts, which could keep an event from us

  /** What a field has in common with the one that a page puts in its place. An id is often a new one then. */
  const knownBy = (e: Element): string => {
    const labels = is(e, "input", "textarea") ? [...e.labels ?? []].map(({ textContent }) => textContent) : []
    const names = ["type", "name", "placeholder", "aria-label"].map((name) => e.getAttribute(name))
    return [e.localName, ...names, ...labels].join("\n")
  }
  /** Whether the page has put another in place of the field that a text went to, and whether that holds anything. */
  const successor = (): "none" | "empty" | "filled" => {
    if (!field || field.element.isConnected) return "none"
    const { element, known, root } = field
    const tree = isRoot(root) && root.isConnected ? root : element.ownerDocument
    const others = [...tree.querySelectorAll("input, textarea, [contenteditable]")]
      .filter((e) => canFill(e) && knownBy(e) === known)
    if (others.length === 0) return "none"
    return others.some((e) => (is(e, "input", "textarea") ? e.value : textIn(e).trim()) !== "") ? "filled" : "empty"
  }

  return {
    /** Has the text go to an element from now on. */
    follow: (e: Element) => {
      if (field?.element !== e) field = { element: e, known: knownBy(e), root: e.getRootNode() }
    },
    conceal: () => {
      isSecret = true
      if (field && canFill(field.element)) secrets.add(field.element)
    },
    followed: () => field?.element,
    successor,
    /** Whether an input that was looked out for hasn't come. */
    isLost: () => arrival === "lost",
    /** Looks out for an input to an element, unless that is a frame, of which the page may hear nothing. */
    expect: (e: Element, aim?: Aim) => {
      arrival = isFrame(e) || is(e, "embed", "object") ? "came" : "lost"
      press = aim && { ...aim, at: performance.now() }
      field = undefined
      isSecret = false
      listen(e.ownerDocument.defaultView)
    },
    /** What became of the last input. */
    arrival: (): Arrival => {
      press = undefined
      isSecret = false
      return successor() === "empty" ? "erased" : arrival
    }
  }
}
export type Hearing = ReturnType<typeof hear>
