/** An outline in words, as a model reads it. */
import * as Array from "effect/Array"
import * as String from "effect/String"
import * as Locators from "effect/ui/testing/Locator"
import type { Node } from "./outlineTypes.ts"
import { quoted, tidy, titled } from "./text.ts"

/** Controls with a line of their own, so that a change to one doesn't repeat the others. */
const alone = new Set([
  "textbox",
  "searchbox",
  "combobox",
  "listbox",
  "checkbox",
  "radio",
  "switch",
  "slider",
  "spinbutton",
  "treeitem"
])
export const controls: ReadonlySet<string> = new Set([
  ...alone,
  "button",
  "link",
  "tab",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "progressbar"
])
const announced = new Set(["dialog", "alertdialog", "alert"])
const states = ["disabled", "readonly", "aria-expanded", "aria-selected", "aria-pressed"]
/** The outermost controls in an element, itself not among them. */
const controlsIn = (node: Node): ReadonlyArray<Node> =>
  Array.flatMap(node.children, (child) => {
    if (child.tag === undefined) return []
    return controls.has(child.role) ? [child] : controlsIn(child)
  })
/** The words of a branch of a tree, without those of the branches in it. */
const branch = ({ children }: Node): string =>
  Array.join(
    Array.map(children, (child) => {
      if (child.tag === undefined) return child.text
      return child.role === "group" ? "" : branch(child)
    }),
    ""
  )

const stateOf = (name: string): string => name === "aria-expanded" ? "open" : String.replace(name, "aria-", "")
/** What a control holds: a tick, or a value. */
const held = ({ props: { checked, value } }: Node): string => {
  if (checked !== undefined) return checked ? " ticked" : " clear"
  return value === undefined ? "" : ` = ${quoted(value)}`
}
/** A control: `[e12 textbox "Email" = "me@example.com"]`. */
const control = (node: Node): string => {
  const { attrs, props, ref, role } = node
  const name = role === "treeitem" ? attrs["aria-label"] ?? branch(node) : node.name
  const shown = name || (props.value === undefined ? Locators.textOf(node) : "") || attrs["placeholder"] ||
    attrs["title"]
  const on = Array.filter(states, (name) => attrs[name] !== undefined && attrs[name] !== "false")
  const now = Array.isArrayNonEmpty(on) ? ` (${Array.join(Array.map(on, stateOf), ", ")})` : ""
  return `[${ref} ${titled(role, tidy(shown ?? ""))}${held(node)}${now}]`
}
export const level = ({ attrs, tag }: Node): number => {
  const [, digit = attrs["aria-level"] ?? "2"] = /^h(\d)$/.exec(tag) ?? []
  return globalThis.Number(digit)
}
/** What comes before an element's own words. */
const opening = (node: Node): string => {
  const { attrs, box, children, name, ref, role, tag } = node
  if (role === "heading") return `${String.repeat("#", level(node))} `
  if (role === "listitem") return "- "
  if (role === "img" && name !== "") return ` (picture ${quoted(name)}) `
  // Chrome lets nothing look into it from here, but input at a point of it gets there.
  return (tag === "iframe" || tag === "frame") && children.length === 0 && box.width > 1 && box.height > 1
    ? ` [${ref} ${titled("iframe", attrs["title"] ?? "")}] (another site's: see it in a screenshot, and use points) `
    : ""
}

/** A line for each field, heading, item and stretch of text, with a ref on each control. */
export const lines = (root: Node): ReadonlyArray<string> => {
  const out: Array<string> = []
  let line = ""
  const end = () => {
    const cells = String.replace(line, /[ \t]*\t[ \t]*/g, " | ")
    const text = String.replace(String.replace(cells, / +/g, " "), /^[ |]+|[ |]+$/g, "")
    if (text !== "" && !/^[-#]+$/.test(text)) out.push(text)
    line = ""
  }
  const write = (text: string) =>
    Array.forEach(String.split(text, "\n"), (part, i) => {
      if (i > 0) end()
      line += part
    })
  const ids = new Set(Array.map(Locators.elements(root), ({ attrs }) => attrs["id"]))
  const isLabel = (node: Node) => {
    const id = node.attrs["for"]
    return node.tag === "label" && (id === undefined ? Array.isReadonlyArrayNonEmpty(controlsIn(node)) : ids.has(id))
  }
  const visit = (node: Node): void => {
    if (node.attrs["aria-hidden"] === "true") return
    if (controls.has(node.role)) {
      write(alone.has(node.role) ? `\n${control(node)}\n` : ` ${control(node)} `)
      // It says its own words, but for a list. There may be controls in it, as what closes a tab.
      if (node.role !== "listbox") return Array.forEach(controlsIn(node), visit)
    }
    // A field says its label itself.
    if (isLabel(node)) return Array.forEach(controlsIn(node), visit)
    if (announced.has(node.role)) write(`\n${titled(node.role, node.name)}:\n`)
    line += opening(node)
    Array.forEach(node.children, (child) => child.tag === undefined ? write(child.text) : visit(child))
  }
  visit(root)
  end()
  return out
}
