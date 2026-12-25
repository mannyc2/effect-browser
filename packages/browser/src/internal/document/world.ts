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
  const { canFill, element, holds, is, isEditable, isElement, isFrame, isInput, labelOf, lastRef, refOf } = own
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
  const { arrival, conceal, expect, follow, followed, isStrayed, successor } = hearing
  const { arm, at, cursor, endSearch, frame, place, unfit, wheelAt } = makeReach(own, hearing)
  const entered = (e: Element) => {
    e.dispatchEvent(new Event("input", { bubbles: true, composed: true }))
    e.dispatchEvent(new Event("change", { bubbles: true }))
  }
  /** Puts the cursor in a field, on all that is in it. */
  const selectAllOf = (e: Element) => {
    if (!holds(e, cursor()) && "focus" in e && typeof e.focus === "function") e.focus()
    if (is(e, "input", "textarea")) e.select()
    else e.ownerDocument.getSelection()?.selectAllChildren(e)
  }
  /** Whether a press on what is no field may have put the cursor in one: what hides its insides from us may have one there. */
  const passesOn = (e: Element, to: Element | null): boolean =>
    is(e, "canvas") || to !== null && (canFill(to) || isFrame(to) || /^(embed|object|.+-.+)$/.test(to.localName))
  /** A value in the form that a field takes, where Chrome makes nothing or black of any other. */
  const forms: Readonly<Record<string, string>> = {
    date: "2026-12-31",
    "datetime-local": "2026-12-31T23:59",
    month: "2026-12",
    week: "2026-W52",
    time: "23:59",
    color: "#ff8800"
  }
  /** Whether a field holds the value that it was given. A range takes the number that is nearest, and that is another one. */
  const isTaken = ({ type, value }: HTMLInputElement, given: string): boolean => {
    if (type === "range") return Number(value) === Number(given)
    return type === "color" ? value !== "#000000" || /^(#0+|black)$/i.test(given) : value !== ""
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
      if (!e?.isConnected) return "gone"
      const isField = canFill(e)
      // What isn't a field may have one in it, which has the cursor by the press alone.
      if (!isField && isStrayed()) return "gone"
      if (isField) follow(e)
      if (secret) conceal()
      if (isInput(e, /^(date|time|datetime-local|month|week|color|range)$/)) return "value"
      if (isField) selectAllOf(e)
      const at = cursor()
      if (isField && !(at && (holds(e, at) || isEditable(at) && holds(at, e)))) return "gone"
      if (!isField && !passesOn(e, at)) return "wrong kind"
      if (at) follow(at)
      return isField ? "text" : "other"
    },
    conceal,
    rest: async (left) => {
      const e = followed()
      const hasRoom = (letters: number) =>
        !is(e, "input", "textarea") || e.maxLength < 0 || e.value.length + letters <= e.maxLength
      const from = performance.now()
      await frame()
      // A field that is full may be about to pass the cursor on.
      do {
        await frame()
      } while (cursor() === e && !hasRoom(1) && performance.now() - from < 300)
      const at = cursor()
      const isLost = e?.isConnected === false && successor() !== "filled"
      if (e && canFill(e) && (isLost || !at || !canFill(at))) return "gone"
      if (at === e && (hasRoom(left) || !hasRoom(1))) return "stays"
      if (at) follow(at)
      return "moves"
    },
    set: (ref, value) => {
      const e = element(ref)
      if (!is(e, "input")) return undefined
      const before = e.value
      e.value = value
      if (value !== "" && !isTaken(e, value)) {
        const form = forms[e.type] ?? e.value
        e.value = before
        return form
      }
      entered(e)
      return undefined
    },
    clear: () => {
      ;(cursor()?.ownerDocument ?? document).execCommand("delete")
    },
    choose: (ref, labels) => {
      const e = element(ref)
      if (!is(e, "select") || !e.isConnected) return []
      const options = [...e.options].filter(({ disabled }) => !disabled)
      if (!labels.every((label) => options.some((option) => labelOf(option) === label))) return options.map(labelOf)
      for (const option of options) option.selected = labels.includes(labelOf(option))
      entered(e)
      return undefined
    },
    at: (x, y, last) => {
      lastRef(last)
      const e = at(x, y)
      return e && refOf(e)
    },
    arm,
    wheelAt,
    focused: (last) => {
      lastRef(last)
      endSearch()
      const e = cursor()
      if (!e) return undefined
      expect(e)
      follow(e)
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
