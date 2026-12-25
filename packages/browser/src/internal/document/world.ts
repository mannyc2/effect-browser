/**
 * Our script in every document, in a world of its own that the page's scripts don't see. It mirrors what shows there, names
 * elements, says when something changes, and readies an element for input. Sent as source, so it uses nothing from outside
 * itself.
 */
import type { World } from "./documentTypes.ts"
import type { facts } from "./facts.ts"
import type { glimpse } from "./glimpse.ts"
import type { hear } from "./hear.ts"
import type { mirror } from "./mirror.ts"
import type { parts } from "./parts.ts"
import type { reach } from "./reach.ts"
import type { see } from "./see.ts"

export const makeWorld = (
  notice: string,
  makeParts: typeof parts,
  makeFacts: typeof facts,
  makeMirror: typeof mirror,
  makeGlimpses: typeof glimpse,
  makeHearing: typeof hear,
  makeReach: typeof reach,
  makeSight: typeof see
): World => {
  const own = makeParts()
  const { element, holds, is, isElement, isInput, isRoot, labelOf, lastRef, refOf, secrets } = own
  const watched = new WeakSet<Node>()
  let changedAt = performance.now()
  /** When something new showed last, or went. A clock or a price that changes in place is no news. */
  let newsAt = changedAt
  let telling = false

  const changed = () => {
    changedAt = performance.now()
    if (telling) return
    telling = true
    setTimeout(() => {
      telling = false
      const tell: unknown = Reflect.get(globalThis, notice)
      if (typeof tell === "function") tell("")
    }, 15)
  }
  const pictures = "input,button,img,canvas,video"
  const shows = (node: Node) =>
    isElement(node) && !/^(script|style|link|meta|noscript|template|iframe)$/.test(node.localName) &&
    (node.textContent?.trim() !== "" || node.matches(pictures) || node.querySelector(pictures) !== null)
  const count = (nodes: NodeList) => [...nodes].filter(shows).length
  const observer = new MutationObserver((records) => {
    changed()
    glimpses.after(records)
    if (records.some(({ addedNodes, removedNodes }) => count(addedNodes) !== count(removedNodes))) newsAt = changedAt
  })
  const happened = ({ target }: Event) => {
    changed()
    glimpses.at(target)
  }
  const watch = (root: Node) => {
    if (watched.has(root)) return
    watched.add(root)
    observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true })
    for (const event of ["input", "change", "scroll", "toggle", "load", "transitionend", "animationend"]) {
      root.addEventListener(event, happened, { capture: true, passive: true })
    }
  }
  const mirrored = makeMirror(own, makeFacts(own), watch)
  const glimpses = makeGlimpses(own, mirrored)
  watch(document)
  addEventListener("resize", changed)
  addEventListener("load", changed)

  const hearing = makeHearing(own)
  const { arrival, expect } = hearing
  const { cursor, deepest, frame, place, unfit } = makeReach(own, hearing)
  const entered = (e: Element) => {
    e.dispatchEvent(new Event("input", { bubbles: true, composed: true }))
    e.dispatchEvent(new Event("change", { bubbles: true }))
  }
  return {
    ...makeSight(own),
    element,
    unfit: (ref, can) => {
      const e = element(ref)
      return e && unfit(e, can)
    },
    read: (last) => {
      lastRef(last)
      const root = mirrored.page()
      const brief = glimpses.read()
      return { url: location.href, title: document.title, root, ...brief, last: lastRef() }
    },
    place,
    focus: (ref, secret) => {
      const e = element(ref)
      if (!e) return "text"
      if (secret) secrets.add(e)
      if (isInput(e, /^(date|time|datetime-local|month|week|color|range)$/)) return "value"
      const root = e.getRootNode()
      const active = isRoot(root) ? root.activeElement : null
      if (active !== e && !holds(e, active) && "focus" in e && typeof e.focus === "function") e.focus()
      if (is(e, "input", "textarea")) e.select()
      else getSelection()?.selectAllChildren(e)
      return "text"
    },
    set: (ref, value) => {
      const e = element(ref)
      if (!is(e, "input")) return
      e.value = value
      entered(e)
    },
    clear: () => {
      document.execCommand("delete")
    },
    choose: (ref, labels) => {
      const e = element(ref)
      if (!is(e, "select")) return []
      const options = [...e.options].filter(({ disabled }) => !disabled)
      if (!labels.every((label) => options.some((option) => labelOf(option) === label))) return options.map(labelOf)
      for (const option of options) option.selected = labels.includes(labelOf(option))
      entered(e)
      return undefined
    },
    at: (x, y, last) => {
      lastRef(last)
      const e = deepest(x, y)
      if (e) expect(e)
      return e && refOf(e)
    },
    focused: (last) => {
      lastRef(last)
      const e = cursor()
      if (!e) return undefined
      expect(e)
      return refOf(e)
    },
    painted: async () => {
      await frame()
      await frame()
      return arrival()
    },
    quiet: async (ms) => {
      const from = performance.now()
      for (;;) {
        const now = performance.now()
        const quietFor = (at: number) => now - Math.max(from, at) >= ms
        if (document.readyState === "complete" && quietFor(newsAt) && (quietFor(changedAt) || now - from >= 3 * ms)) {
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 30))
      }
    }
  }
}
