/**
 * Says which element is meant. These are Effect's own locators, over a page's outline. A string is the whole name, label
 * or text of the element. For a part of it, use a RegExp. Effect still calls its locators experimental, so a minor release
 * of Effect may change them.
 */
import * as Array from "effect/Array"
import * as Formatter from "effect/Formatter"
import { dual } from "effect/Function"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as Locators from "effect/ui/testing/Locator"
import { tidy } from "./internal/page/text.ts"

/** Whether a text is the one meant. */
const matching = (
  meant: string | RegExp,
  holds: (shown: string, meant: string) => boolean
): Predicate.Predicate<string> => {
  if (Predicate.isString(meant)) return (shown) => holds(shown, meant)
  // Without the flags that make `test` go on from the last match.
  const once = new RegExp(meant.source, String.replace(meant.flags, /[gy]/g, ""))
  return (shown) => once.test(shown)
}
const fields = /^(textbox|searchbox|combobox|listbox|checkbox|radio|switch|slider|spinbutton)$/

/**
 * A field by its label, as a person or a screen reader takes it. Effect's own `label` also finds a button by its label,
 * and counts the options of a list in a label as a part of that label.
 */
export const label = (text: string | RegExp): Locators.Locator => {
  const isMeant = matching(text, (name, text) => name === text)
  return Locators.make(`label ${Formatter.format(text)}`, (root) => {
    const found = new Set(Array.map(
      Array.filter(HtmlLocator.accessibleElements(root), ({ name, role }) => fields.test(role) && isMeant(name)),
      ({ node }) => node
    ))
    return Array.filter(Locators.elements(root), (node) => found.has(node))
  })
}

/**
 * Of what a locator finds, only what shows this text among the rest: `Locator.role("row").pipe(Locator.showing("Lisbon"))`.
 * It is how to find a list item, an alert or a dialog, which their text doesn't name.
 */
export const showing: {
  (text: string | RegExp): (self: Locators.Locator) => Locators.Locator
  (self: Locators.Locator, text: string | RegExp): Locators.Locator
} = /*#__PURE__*/ dual(2, (self: Locators.Locator, text: string | RegExp): Locators.Locator => {
  const isMeant = matching(text, String.includes)
  return Locators.make(
    `${self.description} showing ${Formatter.format(text)}`,
    (root) => Array.filter(self.all(root), (node) => isMeant(tidy(Locators.textOf(node))))
  )
})

export {
  /** A field by its placeholder. */
  placeholder,
  /** By role, and by name: `Locator.role("button", { name: "Sign in" })`. */
  role
} from "effect/ui/html/testing/HtmlLocator"
export {
  /** An element's children that match, such as `Locator.all(outline.root, Locator.role("row"))`. */
  all,
  /** Elements that match both. */
  and,
  /** By an attribute that an outline keeps: `id`, `name`, `type`, `href`, `title`, `alt`, `data-testid`, `aria-…` and such. */
  attr,
  /** Only inside what another locator finds: `button.pipe(Locator.inside(dialog))`. */
  inside,
  /** A locator of your own: a description, and a function from the outline to the elements it means. */
  make,
  /** Elements that don't match. */
  not,
  /** By `data-testid`. */
  testId,
  /** The smallest element that shows this text. */
  text,
  /** The text an element shows. */
  textOf
} from "effect/ui/testing/Locator"
export type { Locator, Node } from "effect/ui/testing/Locator"
