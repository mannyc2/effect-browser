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

/** What moves by itself, as a price does. A plain number isn't one, as it may tell a row from the next. */
const amount = /\p{Sc}\s?\d[\d.,]*|\d[\d.,]*[.,]\d+|\d[\d.,]*(?=\s?[\p{Sc}%])/gu
/** The amounts in a text, without regard to how a language writes them. */
const amountsIn = (text: string): ReadonlyArray<number> =>
  Array.map(
    Array.fromIterable(String.matchAll(text, amount)),
    ([found]) => globalThis.Number(String.replace(found, /\D/g, ""))
  )
const areNear = Array.makeEquivalence<number>((was, now) => Math.abs(was - now) <= Math.max(was, now) / 100)
/** Whether one text is the other with something more at one place, but no number. */
const isWithMore = (a: string, b: string): boolean => {
  const [less, more] = a.length < b.length ? [a, b] : [b, a]
  let start = 0
  while (start < less.length && less[start] === more[start]) start++
  const end = String.slice(less, start)
  const between = String.slice(more, start, more.length - end.length)
  return less !== "" && String.endsWith(more, end) && !/\d/.test(between)
}
/** Whether a name still says the same, though a price in it moved. */
const isNamed = (isOne: boolean) => (role: string, was: string, now: string): boolean => {
  if (was === now) return true
  if (controls.has(role) || !areNear(amountsIn(was), amountsIn(now))) return false
  const [before, after] = [String.replace(was, amount, ""), String.replace(now, amount, "")]
  // One and the same may show buttons of its own while the pointer is over it.
  return before === after || isOne && /^(row|listitem|article)$/.test(role) && isWithMore(before, after)
}
const partsOf = (within: string) => String.split(within, / in (?=[a-z]+(?: "| in |$))/)
/** Whether a guard would judge both alike. */
const areLike = Array.makeEquivalence<Element>((was, now) => {
  const areNamed = isNamed(was.ref === now.ref)
  const areAround = Array.makeEquivalence<string>((was, now) => areNamed(String.replace(was, / .*/s, ""), was, now))
  return was.role === now.role && was.leadsTo === now.leadsTo && was.isTicked === now.isTicked &&
    areNamed(was.role, was.name, now.name) && areAround(partsOf(was.within), partsOf(now.within))
})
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
