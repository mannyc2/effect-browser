/** The browser's tools as a model reads them. */
import * as Tool from "effect/ai/Tool"
import * as Toolkit from "effect/ai/Toolkit"
import * as Schema from "effect/Schema"
import { Box, Point, Ref } from "../page/outlineTypes.ts"

const Target = /*#__PURE__*/ Schema.Union([Ref, Point]).annotate({
  description: "A ref from the page, such as e12, or a point of the last screenshot of the whole tab"
})
const Reply = { success: Schema.String, failure: Schema.String, failureMode: "return" } as const

// Reading

export const Look = /*#__PURE__*/ Tool.make("look", {
  description: "Read the whole page as it is now, with a ref for each control. If it was cut, use `from` to read on.",
  parameters: /*#__PURE__*/ Schema.Struct({
    from: /*#__PURE__*/ Schema.optional(
      /*#__PURE__*/ Schema.Finite.annotate({ description: "How many characters to skip" })
    )
  }),
  ...Reply
}).annotate(Tool.Readonly, true)
/** Its handler shows the picture itself, as the tool's model output. */
export const Screenshot = /*#__PURE__*/ Tool.make("screenshot", {
  description: "See the tab, when words aren't enough: a chart, a map, a canvas. Name a part to see it closer.",
  parameters: /*#__PURE__*/ Schema.Struct({
    part: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Union([Ref, Box]))
  }),
  ...Reply
}).annotate(Tool.Readonly, true)
export const Find = /*#__PURE__*/ Tool.make("find", {
  description: "Find the lines of the whole page that hold this text, out of view too.",
  parameters: /*#__PURE__*/ Schema.Struct({ text: Schema.String }),
  ...Reply
}).annotate(Tool.Readonly, true)
export const Wait = /*#__PURE__*/ Tool.make("wait", {
  description: "Wait until the tab's content changes, or until its picture is still, for at most this long.",
  parameters: /*#__PURE__*/ Schema.Struct({
    until: /*#__PURE__*/ Schema.Literals(["changed", "still"]),
    seconds: Schema.Finite
  }),
  ...Reply
}).annotate(Tool.Readonly, true)
export const Tabs = /*#__PURE__*/ Tool.make("tabs", { description: "List the open tabs.", ...Reply })
  .annotate(Tool.Readonly, true)

// Going places

export const Goto = /*#__PURE__*/ Tool.make("goto", {
  description: "Load an address in this tab.",
  parameters: /*#__PURE__*/ Schema.Struct({ url: Schema.String }),
  ...Reply
})
export const Back = /*#__PURE__*/ Tool.make("back", { description: "Go back to the previous page.", ...Reply })
export const SwitchTab = /*#__PURE__*/ Tool.make("switch_tab", {
  description: "Go on in another tab. A tab that a click opens is gone to by itself.",
  parameters: /*#__PURE__*/ Schema.Struct({ tab: Schema.String }),
  ...Reply
})

// Input

export const Click = /*#__PURE__*/ Tool.make("click", {
  description: "Click.",
  parameters: /*#__PURE__*/ Schema.Struct({ on: Target }),
  ...Reply
})
export const Hover = /*#__PURE__*/ Tool.make("hover", {
  description: "Move the pointer there, as to open a menu.",
  parameters: /*#__PURE__*/ Schema.Struct({ on: Target }),
  ...Reply
})
export const Drag = /*#__PURE__*/ Tool.make("drag", {
  description: "Drag from one place to another.",
  parameters: /*#__PURE__*/ Schema.Struct({ from: Target, to: Target }),
  ...Reply
})
export const Fill = /*#__PURE__*/ Tool.make("fill", {
  description: "Type text into a field, in place of what it holds.",
  parameters: /*#__PURE__*/ Schema.Struct({ field: Target, text: Schema.String }),
  ...Reply
})
export const Type = /*#__PURE__*/ Tool.make("type", {
  description: "Type text where the cursor is, as in a document or on a canvas.",
  parameters: /*#__PURE__*/ Schema.Struct({ text: Schema.String }),
  ...Reply
})
export const Press = /*#__PURE__*/ Tool.make("press", {
  description: "Press a key or a chord, such as Enter, Escape or Control+A.",
  parameters: /*#__PURE__*/ Schema.Struct({ keys: Schema.String }),
  ...Reply
})
export const Select = /*#__PURE__*/ Tool.make("select", {
  description: "Choose in a list, by label. Of a list that takes several, name all that are to be chosen.",
  parameters: /*#__PURE__*/ Schema.Struct({ field: Target, options: /*#__PURE__*/ Schema.Array(Schema.String) }),
  ...Reply
})
export const Scroll = /*#__PURE__*/ Tool.make("scroll", {
  description: "Scroll down by this many pixels, or up if negative: the page, or the part that `over` is in.",
  parameters: /*#__PURE__*/ Schema.Struct({ by: Schema.Finite, over: /*#__PURE__*/ Schema.optional(Target) }),
  ...Reply
})

/** All of the tools. Leave some out with `Toolkit.make(BrowserTools.Look, BrowserTools.Click)`, or add yours with `Toolkit.merge`. */
export const toolkit = /*#__PURE__*/ Toolkit.make(
  Look,
  Screenshot,
  Find,
  Wait,
  Tabs,
  Goto,
  Back,
  SwitchTab,
  Click,
  Hover,
  Drag,
  Fill,
  Type,
  Press,
  Select,
  Scroll
)
export type Tools = Toolkit.Tools<typeof toolkit>
