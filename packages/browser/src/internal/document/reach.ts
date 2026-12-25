/** Readies an element for input. Sent as source, so it uses nothing from outside itself. */
import type { Box } from "../page/outlineTypes.ts"
import type { Ability, Placed } from "./documentTypes.ts"
import type { Hearing } from "./hear.ts"
import type { Parts } from "./parts.ts"

export const reach = (
  { boxOf, canFill, controlIn, drawnBy, element, holds, is, isFrame, pressed, styleOf, textIn, within }: Parts,
  { expect, isLost }: Hearing
) => {
  /** The innermost element at a point, through shadow roots and frames. */
  const deepest = (x: number, y: number): Element | undefined => {
    let e = document.elementFromPoint(x, y)
    let [innerX, innerY] = [x, y]
    for (let left = 20; e && left > 0; left--) {
      let inner: Document | ShadowRoot | null = e.shadowRoot
      if (isFrame(e)) [inner, innerX, innerY] = within(e, x, y)
      const next = inner?.elementFromPoint(innerX, innerY)
      if (!next || next === e) break
      e = next
    }
    return e ?? undefined
  }
  /** The same, where the window is. Over a scroll bar there is only the page. */
  const under = (x: number, y: number): Element | undefined =>
    x < 0 || y < 0 || x >= innerWidth || y >= innerHeight ? undefined : deepest(x, y) ?? document.documentElement
  /** What was at the last two points that were asked for, as a drag has two. */
  let found: ReadonlyArray<{ readonly x: number; readonly y: number; readonly e: Element }> = []
  /** How often an input has looked for its target. A search that was given up isn't told so, and ends with the next one. */
  let searches = 0
  /** What has the cursor, through shadow roots and frames. */
  const cursor = (): Element | null => {
    let e = document.activeElement
    for (;;) {
      const inner: Element | null | undefined = e && (isFrame(e) ? e.contentDocument : e.shadowRoot)?.activeElement
      if (!inner) return e
      e = inner
    }
  }
  const words = (e: Element): string => {
    const text = (e.getAttribute("aria-label") ?? textIn(e)).replace(/\s+/g, " ").trim().slice(0, 60)
    return `${e.getAttribute("role") ?? e.localName}${text === "" ? "" : ` ${JSON.stringify(text)}`}`
  }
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
  /** Elements that have moved for a second, and go on. */
  const restless = new WeakSet<Element>()
  /** The control inside of the last target that a press on it would have hit before the pointer went there. */
  let before: Element | undefined
  /** Controls that came up under the pointer, as those of a row do. A press on the row isn't for them. */
  const risen = new WeakSet<Element>()
  /** Whether what a press would hit is such a control. */
  const isRisen = (inner: Element | undefined, isThere: boolean): inner is Element => {
    if (!isThere) before = inner
    const isRedrawn = before && inner && !before.isConnected && words(before) === words(inner)
    if (inner && inner !== before && !isRedrawn) risen.add(inner)
    return inner !== undefined && risen.has(inner)
  }
  /** Why it can't take the input wherever it is, by what it is or by how it is drawn. */
  const unready = (e: Element, shown: Element, can: Ability): Placed | undefined => {
    const because = unfit(e, can)
    if (because) return { because }
    const { height, width } = target(shown)
    const { pointerEvents, visibility } = styleOf(shown)
    if (!width || !height || visibility !== "visible") return { because: "hidden" }
    // Where the pointer goes through a word or an icon, what is right around it takes the press. A control takes none then.
    const isOff = pointerEvents === "none" && /click|hover|drag/.test(can) && shown.matches(pressed)
    return isOff ? { because: "disabled" } : undefined
  }
  const usable = async (e: Element, can: Ability, isThere: boolean, isMeant: () => boolean): Promise<Placed> => {
    const shown = drawnBy(e)
    const why = unready(e, shown, can)
    if (why) return why
    const isThrough = styleOf(shown).pointerEvents === "none"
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
    if (!isMeant() || !isStill && !restless.has(e)) return { because: "moving" }
    const { hit, hits } = look()
    if (!hit) return { because: "covered" }
    if (!hits) return { because: "covered", by: words(hit) }
    const inner = controlIn(shown, hit)
    if (isRisen(inner, isThere) && can !== "hover") return { because: "covered", by: words(inner) }
    const placed = { box, came: !isLost(), leaves: leavesField(shown) }
    expect(hit, { element: shown, hit, isShort: can === "fill" || can === "click" && !placed.leaves })
    return placed
  }

  return {
    cursor,
    unfit,
    /** Ends the search of an input before. */
    endSearch: () => {
      searches++
    },
    at: (x: number, y: number): Element | undefined => {
      searches++
      const e = under(x, y)
      if (e) found = [{ x, y, e }, ...found.slice(0, 1)]
      return e
    },
    arm: (x: number, y: number, isShort: boolean): boolean => {
      const hit = under(x, y)
      if (!hit || hit !== found.find((last) => last.x === x && last.y === y)?.e) return false
      expect(hit, { hit, isShort })
      return true
    },
    frame,
    place: async (ref: string, can: Ability, patience: number, isThere: boolean): Promise<Placed> => {
      const from = performance.now()
      const own = ++searches
      const isMeant = () => own === searches
      for (;;) {
        const e = element(ref)
        if (!e?.isConnected || !isMeant()) return { because: "moving" }
        const placed = await usable(e, can, isThere, isMeant)
        const took = performance.now() - from
        if ("box" in placed || placed.because === "wrong kind" || took > patience) return placed
        // One that never stops, as a button that beats, can be pressed all the same.
        if (placed.because === "moving" && took > 1000) restless.add(e)
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
  }
}
