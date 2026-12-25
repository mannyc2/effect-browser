/** Readies an element for input. Sent as source, so it uses nothing from outside itself. */
import type { Box, Point } from "../page/outlineTypes.ts"
import type { Ability, Placed } from "./documentTypes.ts"
import type { Hearing } from "./hear.ts"
import type { Parts } from "./parts.ts"

export const reach = (
  {
    boxOf,
    canFill,
    drawnBy,
    element,
    holds,
    is,
    isElement,
    isFrame,
    parentOf,
    pressed,
    styleOf,
    textIn,
    within
  }: Parts,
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
  /** How often an input has looked for its target. One that was given up isn't told so, but goes no further than the next. */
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
    if (/fill|type/.test(can) && is(e, "input", "textarea") && e.readOnly) return "disabled"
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
  const usable = async (e: Element, can: Ability, isThere: boolean, expects: typeof expect): Promise<Placed> => {
    const because = unfit(e, can)
    if (because) return { because }
    const shown = drawnBy(e)
    const before = target(shown)
    if (!before.width || !before.height || styleOf(shown).visibility !== "visible") return { because: "hidden" }
    // Where the pointer goes through a word or an icon, what is right around it takes the press. A control takes none then.
    const isThrough = styleOf(shown).pointerEvents === "none"
    if (isThrough && /click|drag/.test(can) && shown.matches(pressed)) return { because: "disabled" }
    const spot = (box: Box) => ({ box, hit: deepest(box.x + box.width / 2, box.y + box.height / 2) })
    /** Whether that is a link or a button in the label that draws a control. A press there does its own, and ticks nothing. */
    const isAside = (hit: Element | undefined): boolean => {
      const inner = (shown === e ? undefined : hit?.closest("a[href], button")) ?? null
      return inner !== null && holds(shown, inner)
    }
    /** Where a press goes, what it would hit, if that is in view, and whether that is the element. */
    const look = () => {
      const all = spot(target(shown))
      const start = { ...all.box, width: all.box.width / 10 }
      const ends = [start, { ...start, x: all.box.x + all.box.width - start.width }]
      const { box, hit } = isAside(all.hit) ? ends.map(spot).find(({ hit }) => !isAside(hit)) ?? all : all
      const isIt = hit && (hit === e || holds(shown, hit) || isThrough && holds(hit, shown) && !is(hit, "body", "html"))
      return { box, hit, hits: isIt && !isAside(hit) }
    }
    const [block, inline] = can === "show" ? ["nearest", "nearest"] as const : ["center", "center"] as const
    if (!look().hits) shown.scrollIntoView({ block, inline, behavior: "instant" })
    if (can === "show") return { box: look().box, came: true, leaves: false }
    const first = look().box
    if (!isThere) await frame()
    const { box, hit, hits } = look()
    const isStill = box.x === first.x && box.y === first.y && box.width === first.width
    if (!isStill && !restless.has(e)) return { because: "moving" }
    if (!hit) return { because: "covered" }
    if (!hits) return { because: "covered", by: words(hit) }
    const placed = { box, came: !isLost(), leaves: leavesField(shown) }
    expects(hit, { element: shown, hit, isShort: can === "fill" || can === "click" && !placed.leaves })
    return placed
  }

  /** Whether nothing around a point scrolls by itself, so that a wheel turns the page there. */
  const isFree = ({ x, y }: Point): boolean => {
    const hit = deepest(x, y)
    if (hit?.ownerDocument !== document) return false
    for (let e: Node | null = hit; e && !is(e, "body", "html"); e = parentOf(e)) {
      if (isFrame(e)) return false
      const isLonger = isElement(e) && (e.scrollHeight > e.clientHeight || e.scrollWidth > e.clientWidth)
      if (isLonger && /auto|scroll/.test(styleOf(e).overflow)) return false
    }
    return true
  }

  return {
    cursor,
    unfit,
    /** Ends the search of an input before. */
    endSearch: () => {
      searches++
    },
    wheelAt: (): Point => {
      searches++
      const root = document.documentElement
      const isLonger = root.scrollHeight > innerHeight || root.scrollWidth > innerWidth
      const isHeld = [root, document.querySelector("body")].some((e) =>
        e !== null && /hidden|clip/.test(styleOf(e).overflowY)
      )
      const shares = [0.5, 0.25, 0.75, 0.02, 0.98]
      const points = shares.flatMap((y) => shares.map((x) => ({ x: x * innerWidth, y: y * innerHeight })))
      const free = isLonger && !isHeld ? points.find(isFree) : undefined
      return free ?? { x: innerWidth / 2, y: innerHeight / 2 }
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
      const expects: typeof expect = (hit, aim) => {
        if (own === searches) expect(hit, aim)
      }
      for (;;) {
        const e = element(ref)
        if (!e?.isConnected || own !== searches) return { because: "moving" }
        const placed = await usable(e, can, isThere, expects)
        const took = performance.now() - from
        if ("box" in placed || placed.because === "wrong kind" || took > patience) return placed
        // One that never stops, as a button that beats, can be pressed all the same.
        if (placed.because === "moving" && took > 1000) restless.add(e)
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
  }
}
