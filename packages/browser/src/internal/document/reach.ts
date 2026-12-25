/** Readies an element for input. Sent as source, so it uses nothing from outside itself. */
import type { Box } from "../page/outlineTypes.ts"
import type { Ability, Arrival, Placed } from "./documentTypes.ts"
import type { Parts } from "./parts.ts"

export const reach = (
  { boxOf, drawnBy, element, is, isEditable, isFrame, isElement, isInput, isRoot, offset, styleOf, textIn }: Parts
) => {
  const parentOf = (node: Node): Node | null =>
    (isElement(node) ? node.assignedSlot : null) ?? node.parentNode ??
      (isRoot(node) && "host" in node ? node.host : null)
  const holds = (outer: Element, inner: Node | null): boolean => {
    for (let node = inner; node; node = parentOf(node)) if (node === outer) return true
    return false
  }
  /** The innermost element at a point, through shadow roots and frames. */
  const deepest = (x: number, y: number): Element | undefined => {
    let e = document.elementFromPoint(x, y)
    for (let left = 20; e && left > 0; left--) {
      const box = boxOf(e)
      const [dx, dy] = isFrame(e) ? [box.x + e.clientLeft, box.y + e.clientTop] : offset(e)
      const inner = isFrame(e) ? e.contentDocument : e.shadowRoot
      const next = inner?.elementFromPoint(x - dx, y - dy)
      if (!next || next === e) break
      e = next
    }
    return e ?? undefined
  }
  /** What has the cursor, through shadow roots. */
  const cursor = (): Element | null => {
    let e = document.activeElement
    while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement
    return e
  }
  const words = (e: Element): string => {
    const text = (e.getAttribute("aria-label") ?? textIn(e)).replace(/\s+/g, " ").trim().slice(0, 60)
    return `${e.getAttribute("role") ?? e.localName}${text === "" ? "" : ` ${JSON.stringify(text)}`}`
  }
  const canFill = (e: Element): boolean =>
    isEditable(e) || is(e, "textarea") ||
    is(e, "input") && !isInput(e, /^(checkbox|radio|file|button|submit|reset|image|hidden)$/)
  /** Controls that a space or a line break presses. */
  const pressed =
    "button, summary, a[href], select, input, [role=button], [role=link], [role=checkbox], [role=radio], " +
    "[role=switch], [role=tab], [role=option], [role^=menuitem]"
  const unfit = (e: Element, can: Ability) => {
    if (can === "fill" && !canFill(e) || can === "select" && !is(e, "select")) return "wrong kind"
    if (can === "type" && !canFill(e) && e.matches(pressed)) return "wrong kind"
    if (can === "fill" && is(e, "input", "textarea") && e.readOnly) return "disabled"
    return can !== "show" && e.closest(":disabled, [aria-disabled=true], [inert]") ? "disabled" : undefined
  }

  /** Whether a press on an element takes the cursor out of a field. */
  const leavesField = (e: Element) => {
    const from = cursor()
    return from !== null && (canFill(from) || is(from, "select")) && !holds(e, from)
  }

  /** Whether the tab paints frames. One in a window that is covered may not. A busy one does, only late. */
  let paints = true
  const frame = () =>
    new Promise<void>((resolve) => {
      const late = setTimeout(() => {
        paints = false
        resolve()
      }, paints ? 500 : 60)
      requestAnimationFrame(() => {
        paints = true
        clearTimeout(late)
        resolve()
      })
    })
  /** What of it is in view, or all of it. Of a link that wraps, the first line, as the middle of it may be beside the link. */
  const target = (e: Element): Box => {
    const [line, second] = [...e.getClientRects()].filter(({ height, width }) => width > 0 && height > 0)
    const box = boxOf(e, second && styleOf(e).display.startsWith("inline") ? line : undefined)
    const [x, y] = [Math.max(box.x, 0), Math.max(box.y, 0)]
    const width = Math.min(box.x + box.width, innerWidth) - x
    const height = Math.min(box.y + box.height, innerHeight) - y
    return width < Math.min(box.width, 10) || height < Math.min(box.height, 10) ? box : { x, y, width, height }
  }
  const isTarget = (target: EventTarget | undefined): target is Element => target !== undefined && "closest" in target
  let arrival: Arrival = "came"
  /** What the next press is for, what it will hit there, as that may be right around it, and since when. */
  let aim: { readonly e: Element; readonly hit: Element; readonly at: number } | undefined
  const come = () => {
    if (arrival === "lost") arrival = "came"
  }
  /**
   * Keeps a press from the page that would get to another element, as the page has just moved the one it is for. So it can
   * be tried again. One that begins a second later is another's, such as of a person who looks on.
   */
  const keep = (event: Event) => {
    if (!aim || !event.isTrusted) return
    const [got] = event.composedPath()
    const isRight = got === aim.hit || isTarget(got) && holds(aim.e, got)
    const isLate = event.type === "pointerdown" && event.timeStamp > aim.at + 1000
    if (isLate || isRight && arrival !== "strayed") {
      aim = undefined
      return
    }
    arrival = "strayed"
    event.preventDefault()
    event.stopImmediatePropagation()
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
  }
  listen(window) // before the page's own scripts, which could keep an event from us
  /** Looks out for an input to an element, unless that is a frame, of which the page may hear nothing. */
  const expect = (e: Element) => {
    arrival = isFrame(e) || is(e, "embed", "object") ? "came" : "lost"
    aim = undefined
    listen(e.ownerDocument.defaultView)
  }
  /** Elements that have moved for a second, and go on. */
  const restless = new WeakSet<Element>()
  const usable = async (e: Element, can: Ability, isThere: boolean): Promise<Placed> => {
    const because = unfit(e, can)
    if (because) return { because }
    const shown = drawnBy(e)
    const before = target(shown)
    if (!before.width || !before.height || styleOf(shown).visibility !== "visible") return { because: "hidden" }
    // Where the pointer goes through a word or an icon, what is right around it takes the press. A control takes none then.
    const isThrough = styleOf(shown).pointerEvents === "none"
    if (isThrough && can === "click" && shown.matches(pressed)) return { because: "disabled" }
    /** What a press there would hit, if it is in view, and whether that is the element. */
    const look = () => {
      const box = target(shown)
      const hit = deepest(box.x + box.width / 2, box.y + box.height / 2)
      return { hit, hits: hit && (holds(shown, hit) || isThrough && holds(hit, shown) && !is(hit, "body", "html")) }
    }
    const [block, inline] = can === "show" ? ["nearest", "nearest"] as const : ["center", "center"] as const
    if (!look().hits) shown.scrollIntoView({ block, inline, behavior: "instant" })
    if (can === "show") return { box: target(shown), came: true, leaves: false }
    const first = target(shown)
    if (!isThere) await frame()
    const box = target(shown)
    const isStill = box.x === first.x && box.y === first.y && box.width === first.width
    if (!isStill && !restless.has(e)) return { because: "moving" }
    const { hit, hits } = look()
    if (!hit) return { because: "covered" }
    if (!hits) return { because: "covered", by: words(hit) }
    const placed = { box, came: arrival !== "lost", leaves: leavesField(shown) }
    expect(hit)
    aim = { e: shown, hit, at: performance.now() }
    return placed
  }

  return {
    cursor,
    deepest,
    holds,
    unfit,
    frame,
    expect,
    arrival: () => {
      aim = undefined
      return arrival
    },
    place: async (ref: string, can: Ability, patience: number, isThere: boolean): Promise<Placed> => {
      const from = performance.now()
      for (;;) {
        const e = element(ref)
        if (!e?.isConnected) return { because: "moving" }
        const placed = await usable(e, can, isThere)
        const took = performance.now() - from
        if ("box" in placed || placed.because === "wrong kind" || took > patience) return placed
        // One that never stops, as a button that beats, can be pressed all the same.
        if (placed.because === "moving" && took > 1000) restless.add(e)
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
  }
}
