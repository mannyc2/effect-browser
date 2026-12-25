/**
 * Keeps what shows on a page for too short a time to be read, as a notice on a long page while the computer is busy. A reading
 * goes through all of the page, and this only through what changes. Sent as source, so it uses nothing from outside itself.
 */
import type { Glimpse, Mirrored } from "../page/tree.ts"
import type { Mirror } from "./mirror.ts"
import type { Parts } from "./parts.ts"

/** Something that came to show, and once a reading finds it gone, what is told of it. */
interface Kept {
  readonly element: Element
  readonly node: Mirrored
  readonly around: ReadonlyArray<Element>
  readonly at: number
  /** The number of the last reading before it. */
  readonly came: number
  readonly told?: Glimpse<Mirrored, string>
}

export const glimpse = (
  { is, isEditable, isElement, isFrame, isSecret, isText, parentOf, refOf }: Parts,
  { alone, isKnown }: Mirror
) => {
  /** The most places looked at between two readings, and the most elements in one. Where more comes, a page fills in. */
  const few = 50
  /** How long something is kept for whoever reads the page more slowly than others do, in milliseconds. */
  const patience = 3000
  let readings = 0
  let looks = 0
  let kept: ReadonlyArray<Kept> = []

  const isPlace = (target: EventTarget | null): target is Element => target !== null && "localName" in target
  const isSomething = (node: Node) => (isElement(node) || isText(node)) && node.textContent?.trim() !== ""
  const aroundOf = (e: Element): ReadonlyArray<Element> => {
    const all: Array<Element> = []
    for (let node = parentOf(e); node && !is(node, "html"); node = parentOf(node)) if (isElement(node)) all.push(node)
    return all
  }
  /** Whether nobody may read, or sees, what is in an element: a secret is written there, or it is a frame that doesn't show. */
  const hides = (e: Element) =>
    isEditable(e) && isSecret(e) ||
    isFrame(e) && !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  /**
   * Looks at an element that may have come to show, while it is there. What was read or looked at already is no news, and
   * before the first reading nobody misses anything.
   */
  const look = (element: Element) => {
    if (readings === 0 || looks >= few || isKnown(element)) return
    if (element.getElementsByTagName("*")[few] || !isSomething(element)) return
    looks++
    const around = aroundOf(element)
    if (around.some(hides)) return
    const node = alone(element)
    if (!node || !isKnown(element)) return
    kept = [...kept, { element, node, around, at: performance.now(), came: readings }]
  }
  return {
    /** Looks at where something happened, as what was still coming into view may show by now. */
    at: (target: EventTarget | null) => {
      if (isPlace(target)) look(target)
    },
    /** Looks at what a page changed. */
    after: (records: ReadonlyArray<MutationRecord>) => {
      const places = new Set<Element>()
      for (const { addedNodes, removedNodes, target, type } of records) {
        // A list that is put in place of another is drawn anew, over and over on some pages.
        if (addedNodes.length > 0 && [...removedNodes].filter(isSomething).length > 1) continue
        for (const node of type === "childList" ? addedNodes : [target]) {
          const place = isElement(node) ? node : node.parentNode
          if (place && isElement(place)) places.add(place)
        }
        if (places.size > few) return
      }
      for (const place of places) look(place)
    },
    /** The number of a reading that has just been made, and what came since others before it and was gone by then. */
    read: (): { readonly reading: number; readonly glimpses: ReadonlyArray<Glimpse<Mirrored, string>> } => {
      const now = performance.now()
      kept = kept.filter(({ at, came }) => came === readings || now - at < patience).map((one) =>
        one.told || isKnown(one.element) ? one : {
          ...one,
          told: { came: one.came, within: one.around.map(refOf), node: { ...one.node, ref: refOf(one.element) } }
        }
      )
      looks = 0
      readings++
      return { reading: readings, glimpses: kept.flatMap(({ told }) => told ? [told] : []).slice(-few) }
    }
  }
}
