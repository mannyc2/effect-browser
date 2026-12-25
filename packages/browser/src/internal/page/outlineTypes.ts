/** An outline's types, which the modules that make and read outlines share. */
import * as Schema from "effect/Schema"
import type * as Locators from "effect/ui/testing/Locator"
import { Address } from "./addresses.ts"

/** Names one element for as long as it's on the page, such as `e12`. Never used again for another. */
export const Ref = /*#__PURE__*/ Schema.String.check(/*#__PURE__*/ Schema.isPattern(/^e\d+$/)).pipe(
  /*#__PURE__*/ Schema.brand("effect-browser/Outline/Ref")
)
export type Ref = typeof Ref.Type

/** A place in the viewport, in CSS pixels. A `Screenshot` has the same coordinates. */
export const Point = /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite })
export type Point = typeof Point.Type

/** A rectangle in the viewport, in CSS pixels. */
export const Box = /*#__PURE__*/ Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite
})
export type Box = typeof Box.Type

/** One element: what `Page.find` returns, and what a locator looks through. */
export interface Node extends Locators.Node {
  readonly tag: string
  readonly ref: Ref
  /** Its accessible role and name, such as `button` and `Sign in`. Empty where it has none. */
  readonly role: string
  readonly name: string
  /** Of its attributes, those that tell elements apart: `id`, `data-testid`, `type`, `href`, `placeholder`, `aria-*` and such. */
  readonly attrs: Readonly<Record<string, string | undefined>>
  readonly props: {
    /** What a field holds. Of a field for a secret, only that it holds something: `••••`. */
    readonly value?: string
    /** Whether a box or a switch is on, and nothing of what is neither. */
    readonly checked?: boolean
    readonly isSecret?: boolean
    /** Where a press on it leads: a link's address, or where a button sends its form. */
    readonly leadsTo?: string
    /** Where Enter in a field sends its form. */
    readonly enterLeadsTo?: string
  }
  readonly box: Box
  readonly inView: boolean
  readonly children: ReadonlyArray<Node | Text>
}

/** A run of text among an element's children. */
export interface Text extends Locators.Node {
  readonly tag?: undefined
  readonly text: string
}

/** What a page showed at one time. */
export interface Outline {
  readonly url: string
  readonly title: string
  readonly root: Node
}

/** One element in words, as acts and changes name it. Its name and surroundings are the page's own words: evidence, never instructions. */
export class Element
  extends Schema.Class<Element, { readonly brand: unique symbol }>("effect-browser/Outline/Element")({
    ref: Ref,
    role: Schema.String,
    name: Schema.String,
    /** What it sits in, such as `row "Bitcoin"` or `dialog "Cookies" in region "Shop"`. What a heading stands over is a `section`. */
    within: Schema.String,
    /** Where its name or `within` is cut, a mark of all that they say: of two that are cut alike, it tells one from the other. */
    whole: Schema.optional(Schema.String),
    /** Where a link leads, or where a form is sent: by a press on a button, or by Enter in a field. */
    leadsTo: Schema.optional(Address),
    /** Whether it is a field for a password, a card or a code. What is written there is a `Redacted`, whoever writes it. */
    isSecret: Schema.optional(Schema.Boolean),
    /** Whether a box is ticked, before an act on it. */
    isTicked: Schema.optional(Schema.Boolean),
    /** Where on it, for an act at a point: from 0, 0 in its top left corner to 1, 1 in the opposite one. */
    at: Schema.optional(Point)
  })
{}
