/** Whether an act is still what its guards let pass, as a page goes on changing while they decide. */
import * as Array from "effect/Array"
import * as String from "effect/String"
import type { Act, Request, Target } from "./actTypes.ts"
import { withoutSecrets } from "./addresses.ts"
import { isPoint } from "./find.ts"
import type { Element } from "./outlineTypes.ts"
import { titled } from "./text.ts"
import { controls } from "./words.ts"

export const elementsOf = (act: Act): ReadonlyArray<Element> => {
  if (act._tag === "Drag") return [act.element, act.to]
  if (act._tag === "Scroll") return act.over === undefined ? [] : [act.over]
  return "element" in act ? [act.element] : []
}
/** The same request for the very elements that were found for it, or for what is now at its points. */
export const pinned = (request: Request, act: Act): Request => {
  const [on, to] = elementsOf(act)
  const pin = (target: Target, element: Element | undefined): Target =>
    element === undefined || isPoint(target) ? target : element
  if (request._tag === "Drag") return { ...request, on: pin(request.on, on), to: pin(request.to, to) }
  if (request._tag === "Scroll") return { ...request, over: request.over && pin(request.over, on) }
  return "on" in request ? { ...request, on: pin(request.on, on) } : request
}

const letters = (text: string): string => String.replace(text, /[^\p{L}]/gu, "")
/** What of a name has to stay. A number in a row, an item or a cell moves by itself, as a price does, and so does a bare one. */
const steady = (role: string, name: string): string => {
  const words = letters(name)
  const moves = /^(row|listitem|cell|gridcell)$/.test(role) || words === "" && !controls.has(role)
  return moves ? words : name
}
/** Whether one text is the other with something more at one place, but no number. */
const isWithMore = (a: string, b: string): boolean => {
  const [less, more] = a.length < b.length ? [a, b] : [b, a]
  let start = 0
  while (start < less.length && less[start] === more[start]) start++
  const end = String.slice(less, start)
  const between = String.slice(more, start, more.length - end.length)
  return less !== "" && String.endsWith(more, end) && !/\d/.test(between)
}
/** Whether a name is still the same. A row, a card or a link may show buttons of its own while the pointer is over it. */
const isNamed = (role: string, was: string, now: string): boolean => {
  const [before, after] = [steady(role, was), steady(role, now)]
  return before === after || (!controls.has(role) || role === "link") && isWithMore(before, after)
}
const areAround = Array.makeEquivalence<string>((was, now) => isNamed(String.replace(was, / .*/s, ""), was, now))
/** Whether a guard would judge both alike. */
const areLike = Array.makeEquivalence<Element>((was, now) =>
  was.role === now.role && was.leadsTo === now.leadsTo && was.isTicked === now.isTicked &&
  isNamed(was.role, was.name, now.name) &&
  areAround(String.split(was.within, " in "), String.split(now.within, " in "))
)
/** An address without the place on the page, which changes as a page scrolls, unless that is a route of the page's own. */
const pageOf = (url: string): string => String.replace(url, /#(?![/!]).*$/s, "")

export const isSame = (was: Act, now: Act): boolean =>
  pageOf(was.url) === pageOf(now.url) && areLike(elementsOf(was), elementsOf(now))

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
