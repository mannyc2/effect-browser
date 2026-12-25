/** Keys as Chrome's protocol wants them. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { NotFound } from "../../PageError.ts"
import { ending } from "./ending.ts"

type Known = readonly [code: string, keyCode: number, text?: string]
const named: Readonly<Record<string, Known>> = {
  Enter: ["Enter", 13, "\r"],
  Tab: ["Tab", 9],
  Escape: ["Escape", 27],
  Backspace: ["Backspace", 8],
  Delete: ["Delete", 46],
  Space: ["Space", 32, " "],
  ArrowLeft: ["ArrowLeft", 37],
  ArrowUp: ["ArrowUp", 38],
  ArrowRight: ["ArrowRight", 39],
  ArrowDown: ["ArrowDown", 40],
  Home: ["Home", 36],
  End: ["End", 35],
  PageUp: ["PageUp", 33],
  PageDown: ["PageDown", 34],
  Insert: ["Insert", 45],
  Alt: ["AltLeft", 18],
  Control: ["ControlLeft", 17],
  Meta: ["MetaLeft", 91],
  Shift: ["ShiftLeft", 16]
}
/** The keys of an American keyboard that write a sign, by what each writes alone and with Shift. */
const signs: ReadonlyArray<readonly [written: string, code: string, keyCode: number]> = [
  [" ", "Space", 32],
  ["0)", "Digit0", 48],
  ["1!", "Digit1", 49],
  ["2@", "Digit2", 50],
  ["3#", "Digit3", 51],
  ["4$", "Digit4", 52],
  ["5%", "Digit5", 53],
  ["6^", "Digit6", 54],
  ["7&", "Digit7", 55],
  ["8*", "Digit8", 56],
  ["9(", "Digit9", 57],
  [";:", "Semicolon", 186],
  ["=+", "Equal", 187],
  [",<", "Comma", 188],
  ["-_", "Minus", 189],
  [".>", "Period", 190],
  ["/?", "Slash", 191],
  ["`~", "Backquote", 192],
  ["[{", "BracketLeft", 219],
  ["\\|", "Backslash", 220],
  ["]}", "BracketRight", 221],
  ["'\"", "Quote", 222]
]
const bits: Readonly<Record<string, number>> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 }
/** What a chord does while editing, on every system alike. Chrome leaves it to the system, and a headless one does nothing. */
const editing: Readonly<Record<string, string>> = {
  a: "selectAll",
  c: "copy",
  x: "cut",
  v: "paste",
  z: "undo",
  y: "redo"
}

export const modifiers = (keys: ReadonlyArray<string>): number =>
  Array.reduce(Array.dedupe(keys), 0, (sum, key) => sum + (bits[key] ?? 0))

/** A key that has no name of its own: a letter, a digit, a sign or a function key. */
const plainly = (key: string): Known => {
  const upper = String.toUpperCase(key)
  const [, f] = /^F(\d\d?)$/.exec(key) ?? []
  if (f !== undefined) return [key, 111 + globalThis.Number(f)]
  if (/^[A-Z]$/.test(upper)) return [`Key${upper}`, Option.getOrElse(String.charCodeAt(upper, 0), () => 0), key]
  const [, code, keyCode] = Array.findFirst(signs, ([written]) => String.includes(written, key)).pipe(
    Option.getOrElse(() => ["", "", 0] as const)
  )
  return [code, keyCode, key]
}

type KeyEvent = Protocol.Input.DispatchKeyEventRequest
/** What to send when a key goes down or up while others are held. */
const turn = (type: "keyDown" | "keyUp", key: string, held: ReadonlyArray<string>): KeyEvent => {
  const isDown = type === "keyDown"
  const all = modifiers(held)
  const [code, windowsVirtualKeyCode, text] = Record.has(named, key) ? named[key] ?? plainly(key) : plainly(key)
  const cased = (text: string) => Array.contains(held, "Shift") ? String.toUpperCase(text) : text
  const command = isDown && modifiers(Array.intersection(held, ["Control", "Meta"])) > 0
    ? editing[String.toLowerCase(key)]
    : undefined
  // With a modifier other than Shift it is a command, and writes nothing.
  const written = isDown && text !== undefined && (all & 7) === 0 ? cased(text) : undefined
  return {
    type: isDown && written === undefined ? "rawKeyDown" : type,
    key: key === "Space" ? " " : key.length === 1 ? cased(key) : key,
    code,
    windowsVirtualKeyCode,
    modifiers: all,
    ...(written !== undefined && { text: written }),
    ...(command !== undefined && { commands: [command] })
  }
}
/** Presses each key while those before it are down, and lets them all go once the effect has ended. */
export const hold = <E2, R2>(
  send: (event: KeyEvent) => Effect.Effect<unknown, E2, R2>,
  keys: ReadonlyArray<string>,
  held: ReadonlyArray<string>
) =>
<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | E2, R | R2> =>
  Array.reduceRight(keys, effect, (inner: Effect.Effect<A, E | E2, R | R2>, key, i) => {
    const before = [...held, ...Array.take(keys, i)]
    // Who is interrupted while it goes down can't know whether it did, so it goes up in any case.
    return Effect.andThen(send(turn("keyDown", key, before)), inner).pipe(
      Effect.ensuring(ending(send(turn("keyUp", key, before))))
    )
  })

/** Presses one key and lets it go, in one go: Chrome keeps the order of what it is sent. */
export const strike = <E, R>(send: (event: KeyEvent) => Effect.Effect<unknown, E, R>) => (key: string) =>
  Effect.all([send(turn("keyDown", key, [])), send(turn("keyUp", key, []))], { concurrency: 2, discard: true })

const isKnown = (key: string): boolean =>
  Record.has(named, key) || /^F\d\d?$/.test(key) || Array.fromIterable(key).length === 1

/** The names that begin alike or hold the same, or the usual ones where none does. */
const near = (key: string): ReadonlyArray<string> => {
  const lower = String.toLowerCase(key)
  const names = Record.keys(named)
  const alike = Array.filter(names, (name) => {
    const own = String.toLowerCase(name)
    return String.includes(own, lower) || own[0] === lower[0]
  })
  return Array.take(Array.isArrayNonEmpty(alike) ? alike : names, 5)
}

/** `Control+Shift+K` as its keys. A `+` at the end is the key itself. */
export const chord = Effect.fnUntraced(function*(keys: string) {
  const parts = String.split(String.replace(keys, /\+$/, "Plus"), "+")
  const all = Array.map(parts, (key) => key === "Plus" ? "+" : key)
  const unknown = Array.findFirst(all, (key) => !isKnown(key))
  if (Option.isNone(unknown)) return all
  return yield* new NotFound({ target: `the key ${unknown.value}`, closest: near(unknown.value) })
})
