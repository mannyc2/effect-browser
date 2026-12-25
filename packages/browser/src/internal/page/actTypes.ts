/** Acts as data: as they are asked for, and as they are about to be done. */
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import type { Locator } from "effect/ui/testing/Locator"
import { Address } from "./addresses.ts"
import { Element, Point, type Ref } from "./outlineTypes.ts"

type Written = string | Redacted.Redacted

/** Text to type. A secret encodes as `<redacted>`, so it never gets into a log, a file or a model's prompt. */
export const Text: Schema.Codec<Written, string> = /*#__PURE__*/ Schema.String.pipe(
  /*#__PURE__*/ Schema.decodeTo(
    /*#__PURE__*/ Schema.Union([Schema.String, /*#__PURE__*/ Schema.Redacted(Schema.String)]),
    /*#__PURE__*/ SchemaTransformation.transform({
      decode: (text): Written => text,
      encode: (text) => Redacted.isRedacted(text) ? "<redacted>" : text
    })
  )
)

const on = {
  /** The address of the page it is done to. */
  url: Address,
  /** The keys that `Page.holding` keeps down meanwhile. */
  holding: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(Schema.String))
}

/** One thing about to be done to a page. Usable as the input of a `Decision`. */
export const Act = /*#__PURE__*/ Schema.TaggedUnion({
  Goto: { ...on, to: Address },
  Back: on,
  Reload: on,
  Click: {
    ...on,
    element: Element,
    button: /*#__PURE__*/ Schema.Literals(["left", "right", "middle"]),
    count: Schema.Int
  },
  Hover: { ...on, element: Element },
  Drag: { ...on, element: Element, to: Element },
  Fill: { ...on, element: Element, text: Text },
  Type: { ...on, element: Element, text: Text },
  /** A letter that is pressed in a field for a secret is one itself. */
  Press: { ...on, element: Element, keys: Text },
  /** `over` is what the pointer is over, so what scrolls. Without it, the page does. */
  Scroll: { ...on, by: Point, over: /*#__PURE__*/ Schema.optional(Element) },
  Select: { ...on, element: Element, options: /*#__PURE__*/ Schema.Array(Schema.String) }
})
export type Act = typeof Act.Type

/** What an act is done to: a locator, an element that `Page.find` returned, a ref, or a point of the viewport. */
export type Target = Locator | { readonly ref: Ref } | Ref | Point

/** An act as a program asks for it, before the page has been searched for its target. */
export type Request =
  | { readonly _tag: "Goto"; readonly to: string }
  | { readonly _tag: "Back" }
  | { readonly _tag: "Reload" }
  | {
    readonly _tag: "Click"
    readonly on: Target
    readonly button: "left" | "right" | "middle"
    readonly count: number
  }
  | { readonly _tag: "Hover"; readonly on: Target }
  | { readonly _tag: "Drag"; readonly on: Target; readonly to: Target }
  | { readonly _tag: "Fill"; readonly on: Target; readonly text: Written }
  | { readonly _tag: "Type"; readonly text: Written }
  | { readonly _tag: "Press"; readonly keys: Written }
  | { readonly _tag: "Scroll"; readonly by: Point; readonly over: Target | undefined }
  | { readonly _tag: "Select"; readonly on: Target; readonly options: ReadonlyArray<string> }
