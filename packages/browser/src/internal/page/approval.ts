/** Whether an act is still what its guards let pass, as a page goes on changing while they decide. */
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as String from "effect/String"
import type { Act } from "./actTypes.ts"
import { withoutSecrets } from "./addresses.ts"
import type { Element } from "./outlineTypes.ts"
import { titled } from "./text.ts"
import { controls } from "./words.ts"

export const elementsOf = (act: Act): ReadonlyArray<Element> => {
  if (act._tag === "Drag") return [act.element, act.to]
  if (act._tag === "Scroll") return act.over === undefined ? [] : [act.over]
  return "element" in act ? [act.element] : []
}
const letters = (text: string): string => String.replace(text, /[^\p{L}]/gu, "")
/** What of a name has to stay. A number in a row, an item or a cell moves by itself, as a price does, and so does a bare one. */
const steady = (role: string, name: string): string => {
  const words = letters(name)
  const moves = /^(row|listitem|cell|gridcell)$/.test(role) || words === "" && !controls.has(role)
  return moves ? words : name
}
/** What a guard judged an element by. */
const judged = ({ isTicked, leadsTo, name, role, within }: Element) => ({
  role,
  leadsTo,
  isTicked,
  name: steady(role, name),
  within: Array.map(String.split(within, " in "), (outer) => steady(String.replace(outer, / .*/s, ""), outer))
})
/** An address without the place on the page, which changes as a page scrolls, unless that is a route of the page's own. */
const pageOf = (url: string): string => String.replace(url, /#(?![/!]).*$/s, "")

export const isSame = (was: Act, now: Act): boolean =>
  pageOf(was.url) === pageOf(now.url) &&
  Equal.equals(Array.map(elementsOf(was), judged), Array.map(elementsOf(now), judged))

/** What an act is done to, and where: `button "Delete" in row "Ada" at https://shop.example`. */
export const placeOf = (act: Act): string => {
  const elements = Array.map(elementsOf(act), ({ leadsTo, name, role, within }) => {
    const place = within === "" ? "" : ` in ${within}`
    return `${role === "page" ? "the page" : titled(role, name)}${place}${
      leadsTo === undefined ? "" : ` to ${withoutSecrets(leadsTo)}`
    }`
  })
  return `${Array.join(elements, " and ") || "the page"} at ${withoutSecrets(act.url)}`
}
