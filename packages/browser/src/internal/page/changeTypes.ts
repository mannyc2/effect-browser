/** A change of a page as data. */
import * as Schema from "effect/Schema"
import { Act } from "./actTypes.ts"
import { Element } from "./outlineTypes.ts"

/** One element's text, value or presence changed. A password's value reads `••••`. */
export class Change extends Schema.Class<Change, { readonly brand: unique symbol }>("effect-browser/Change/Change")({
  /** `came and went` is only for what `net` folds, such as a notice that showed briefly. */
  kind: Schema.Literals(["appeared", "changed", "went", "came and went"]),
  element: Element,
  before: Schema.optional(Schema.String),
  after: Schema.optional(Schema.String),
  at: Schema.DateTimeUtc,
  /** How many changes this stands for: 1, or more once folded by `net`. */
  times: Schema.Int,
  /** The act it followed, where it was that act's doing and not a page that changes by itself. */
  followed: Schema.optional(Act)
}) {}
