/** The cursor and the keys of a made-up page, as Chrome has them. Sent as source, so it uses nothing from outside itself. */
import type { Protocol } from "devtools-protocol"
import type { Mirrored } from "../page/tree.ts"
import type { World } from "./documentTypes.ts"
import type { Facts } from "./facts.ts"
import type { Parts } from "./parts.ts"

export type KeyEvent = Protocol.Input.DispatchKeyEventRequest
/** Where the cursor is in a text, or what of it is selected. */
interface Cursor {
  readonly text: string
  readonly from: number
  readonly to: number
  /** What the field said that it holds. A script may change that, and half a number is nothing to it. */
  readonly held: string
}
interface Rest {
  readonly fire: (e: Element | undefined, type: string) => void
  /** Says what Chrome does here and a made-up page can't. */
  readonly cannot: (what: string) => void
}

export const keyboard = (
  { is, isEditable, isInput }: Parts,
  { isOn, isWritten, sendingOf }: Facts,
  { element, focused, read }: World,
  { cannot, fire }: Rest
) => {
  const cursors = new WeakMap<Element, Cursor>()
  /** Where Tab goes on from while nothing has the cursor. */
  let clicked: Element | undefined
  const stops = "a[href], area[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex], " +
    "[contenteditable]:not([contenteditable=false])"
  const moving = /^(Arrow|Home|End|Page)/

  const unknown = () => cannot("do what this key does there")
  const active = () => element(focused(0) ?? "")
  /** Puts the cursor on an element, or nowhere. */
  const focus = (e: Element | null | undefined) => {
    const now = active()
    if (e instanceof HTMLElement) e.focus()
    else if (now instanceof HTMLElement) now.blur()
  }

  // Texts

  const isField = (e: Element): boolean => isWritten(e) || is(e, "textarea") || isEditable(e)
  const heldBy = (e: Element) => is(e, "input", "textarea") ? e.value : e.textContent
  const cursorIn = (e: Element): Cursor => {
    const held = heldBy(e)
    const known = cursors.get(e)
    return known?.held === held ? known : { held, text: held, from: held.length, to: held.length }
  }
  const select = (e: Element, from: number, to = from) => {
    cursors.set(e, { ...cursorIn(e), from, to })
  }
  /** Writes in place of a part of the text, with the cursor after that. */
  const put = (e: Element, from: number, to: number, written: string) => {
    if (from === to && written === "") return
    const { text } = cursorIn(e)
    const now = `${text.slice(0, from)}${written}${text.slice(to)}`
    if (is(e, "input", "textarea")) e.value = now
    else e.textContent = now
    cursors.set(e, { held: heldBy(e), text: now, from: from + written.length, to: from + written.length })
    fire(e, "input")
    fire(e, "change")
  }
  /** As much of a text as a field takes: signs of a number, or a single line. */
  const taken = (e: Element, text: string): string => {
    if (isInput(e, /^number$/)) return text.replace(/[^\deE.+-]/g, "")
    return is(e, "input") ? text.replace(/[\r\n]+$/, "").replace(/\r\n?|\n/g, " ") : text
  }
  const write = (e: Element, text: string) => {
    const { from, to } = cursorIn(e)
    const written = taken(e, text)
    if (written !== "") put(e, from, to, written)
  }
  /** The ends of what is selected, or the places a letter before and after the cursor. */
  const around = ({ from, text, to }: Cursor): readonly [before: number, after: number] => {
    if (from !== to) return [from, to]
    const [before = ""] = /.$/su.exec(text.slice(0, from)) ?? []
    const [after = ""] = text.slice(to)
    return [from - before.length, to + after.length]
  }

  // Keys

  /** Enter in a field, which presses a button of its form where it has one. */
  const submit = (e: HTMLInputElement) => {
    const sending = sendingOf(e)
    if (sending?.by) fire(sending.by, "click")
    else sending?.form.requestSubmit()
  }
  /** What a key does where a text is written. Those that go by its lines and words can do nothing here. */
  const edit = (e: Element, { commands = [], key, modifiers, text }: KeyEvent): void => {
    const cursor = cursorIn(e)
    const [before, after] = around(cursor)
    if (commands.includes("selectAll")) return select(e, 0, cursor.text.length)
    if (!modifiers && key === "ArrowLeft") return select(e, before)
    if (!modifiers && key === "ArrowRight") return select(e, after)
    const isErasing = key === "Backspace" || key === "Delete"
    if (commands.length > 0 || moving.test(key ?? "") || isErasing && modifiers) return unknown()
    if (is(e, "input", "textarea") && e.readOnly) return
    if (key === "Backspace") return put(e, before, cursor.to, "")
    if (key === "Delete") return put(e, cursor.from, after, "")
    if (text !== undefined) write(e, text === "\r" ? "\n" : text)
  }
  /** What a key does to any other control. */
  const use = (e: Element, { key = "", text }: KeyEvent): void => {
    const isLink = e.matches("a[href], area[href]")
    const isButton = is(e, "button", "summary") || isInput(e, /^(button|submit|reset|image|file)$/)
    const isBox = isInput(e, /^(checkbox|radio)$/)
    const isList = is(e, "select") || isInput(e, /^(color|date|datetime-local|month|time|week)$/)
    const moves = moving.test(key) && (isList || isInput(e, /^(radio|range)$/))
    if (text === "\r" ? isLink || isButton : text === " " && (isButton || isBox)) fire(e, "click")
    else if (text === "\r" && isInput(e, /^(?!color)/)) submit(e)
    else if (moves || isList && text !== undefined || isLink && key === "Enter") unknown()
  }

  // Tab

  const numberOf = (e: Element) => Number(e.getAttribute("tabindex") ?? 0) || 0
  const isStop = (e: Element, from: Element | undefined): boolean => {
    if (!e.matches(stops) || !isOn(e) || e.closest("[inert]") || numberOf(e) < 0) return false
    if (is(e, "summary") && !e.hasAttribute("tabindex")) return is(e.parentElement, "details")
    if (!isInput(e, /^radio$/)) return true
    // Of a group of radio buttons it takes the one that is on, and from one of them it leaves the group.
    const isMate = (other: Element | undefined) =>
      isInput(other, /^radio$/) && other.name === e.name && other.form === e.form
    const mates = [...document.querySelectorAll("input")].filter(isMate)
    return !isMate(from) && (e.checked || !mates.some(({ checked }) => checked))
  }
  /** All that shows, in the order of the page. */
  const shown = (): ReadonlyArray<Element> => {
    const all = ({ children, ref }: Mirrored): ReadonlyArray<Element> => {
      const e = element(ref)
      return [...e ? [e] : [], ...children.flatMap((child) => child.tag === undefined ? [] : all(child))]
    }
    const { root } = read(0)
    return root ? all(root) : []
  }
  const move = (isBack: boolean) => {
    const now = active()
    const from = now === document.body ? clicked : now
    const all = shown().filter((e) => e === from || isStop(e, from))
    const numbered = all.filter((e) => numberOf(e) > 0).toSorted((a, b) => numberOf(a) - numberOf(b))
    const order = [...numbered, ...all.filter((e) => numberOf(e) <= 0)]
    const at = order.findIndex((e) => e === from)
    const next = isBack ? order[at < 0 ? order.length - 1 : at - 1] : order[at + 1]
    // After the last one the cursor leaves the page, and comes back to the first.
    clicked = undefined
    focus(next)
    if (!next || !isField(next)) return
    if (is(next, "input")) select(next, 0, cursorIn(next).text.length)
    else if (isEditable(next) || !cursors.has(next)) select(next, 0)
  }

  return {
    /** Puts the cursor where a click is. In a text that is its end, as nothing here says where its words are. */
    point: (e: Element, count: number): void => {
      const near = e.closest(`${stops}, label`)
      const to = is(near, "label") ? near.control : near
      clicked = e
      focus(to && isOn(to) ? to : undefined)
      if (!to || !isField(to)) return
      const { text } = cursorIn(to)
      // Two clicks select a word, and three a line.
      const isPart = count === 2 ? !/^[\p{L}\p{N}_]*$/u.test(text) : count > 2 && text.includes("\n")
      if (isPart) cannot("tell what so many clicks select there")
      select(to, count > 1 ? 0 : text.length, text.length)
    },
    fill: (e: Element, text: string): void => {
      clicked = e
      focus(e)
      // The value of any other is set.
      if (!isInput(e, /^(date|time|datetime-local|month|week|color|range)$/)) {
        put(e, 0, cursorIn(e).text.length, taken(e, text))
      }
    },
    /** Writes a whole text at once. */
    type: (text: string): void => {
      const e = active()
      if (e && isField(e)) write(e, text)
      else cannot("type into a field of this kind")
    },
    key: (event: KeyEvent): void => {
      const { code = "", key = "", modifiers = 0, text, type } = event
      const isDown = type !== "keyUp"
      const e = active()
      const told = new KeyboardEvent(isDown ? "keydown" : "keyup", {
        key,
        code,
        altKey: (modifiers & 1) > 0,
        ctrlKey: (modifiers & 2) > 0,
        metaKey: (modifiers & 4) > 0,
        shiftKey: (modifiers & 8) > 0,
        bubbles: true,
        cancelable: true,
        composed: true
      })
      if (!e?.dispatchEvent(told) || !isDown) return
      if (key === "Tab") {
        // With another key than Shift it is Chrome's own.
        if ((modifiers & 7) === 0) move((modifiers & 8) > 0)
      } else if (!isField(e)) use(e, event)
      else if (text === "\r" && is(e, "input")) submit(e)
      else edit(e, event)
    }
  }
}
