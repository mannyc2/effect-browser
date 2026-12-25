import type { Break } from "../break.ts"

const ai = "browser/src/ai/"
const one = (name: string, file: string, from: string, to: string, ...fails: ReadonlyArray<string>): Break => ({
  name,
  edits: [{ file, from, to }],
  fails: fails.map((id) => `tools.${id}`)
})

export default [
  one(
    "acts are said and not done",
    `${ai}PageControl.ts`,
    "Effect.result(step(page))",
    "Effect.result(Effect.void)",
    "order",
    "order-at-once",
    "find",
    "taken-over",
    "tab-closes",
    "crashed-tab",
    "switch",
    "goto-and-back"
  ),
  one(
    "a failure stops nothing",
    `${ai}PageControl.ts`,
    "          failure = done.failure;\n          break;",
    "          failure = done.failure;\n          continue;",
    "stops-at-failure"
  ),
  one(
    "acts answer nothing",
    `${ai}PageControl.ts`,
    "observation: Result.getOrNull(seen),",
    "observation: null,",
    "follows-link",
    "tab-opens",
    "short-answer"
  ),
  one(
    "failures go untold",
    `${ai}PageControl.ts`,
    "const error = failure === undefined ? null : told(failure);",
    "const error = null;",
    "choices",
    "wrong-ref",
    "failed-page",
    "page-hangs",
    "silent-server"
  ),
  one(
    "failures without a reason",
    `${ai}PageControl.ts`,
    "const error = failure === undefined ? null : told(failure);",
    `const error = failure === undefined ? null : "It failed.";`,
    "refused"
  ),
  one(
    "no states",
    "browser/src/internal/reading/controls.inpage.ts",
    "value === true ? [name] : []",
    `name === "none" && value === true ? [name] : []`,
    "switch"
  ),
  one(
    "nothing covers anything",
    "browser/src/internal/input/targets.inpage.ts",
    "return { error: \"covered\", detail: `${ref} is covered by ${describe(hit)}` };",
    "",
    "covered"
  ),
  one(
    "dialogs go unsaid",
    `${ai}internal/receipts.ts`,
    "`A ${kind} dialog said ${JSON.stringify(message)}, and it was ${answer}.`",
    "`A ${kind} dialog.`",
    "dialog"
  ),
  one(
    "null is a value",
    `${ai}BrowserTools.ts`,
    "Schema.optionalKey(Schema.NullOr(schema).annotate(annotations))",
    "Schema.optionalKey(schema.annotate(annotations))",
    "nulls"
  ),
  one(
    "no parameters as an empty struct",
    `${ai}BrowserTools.ts`,
    `description: "Read the visible page and controls. Only observed controls may receive actions.",\n  parameters: Tool.EmptyParams,`,
    `description: "Read the visible page and controls. Only observed controls may receive actions.",\n  parameters: Schema.Struct({}),`,
    "schemas"
  ),
  one(
    "the picture is always still",
    "browser/src/timeline/Stillness.ts",
    "    yield* quiet(quietMillis);\n",
    "    if (quietMillis < 0) yield* quiet(quietMillis);\n",
    "canvas"
  ),
  one(
    "points as in the picture",
    `${ai}BrowserTools.ts`,
    "const at = { x: x / scale, y: y / scale };",
    "const at = { x, y };",
    "smaller-picture"
  ),
  one(
    "points twice as far",
    `${ai}BrowserTools.ts`,
    "const at = { x: x / scale, y: y / scale };",
    "const at = { x: (2 * x) / scale, y: (2 * y) / scale };",
    "fine-screen"
  ),
  one(
    "a wait that ended is met",
    `${ai}PageControl.ts`,
    "met ? [] : [`The wait ended after ${millis} ms unmet.`]",
    "[]",
    "wait"
  ),
  one(
    "keys go nowhere",
    `${ai}BrowserTools.ts`,
    "(page) => page.press(keys, { times, holdMillis }),",
    "() => Effect.void,",
    "press"
  ),
  one(
    "any address will do",
    `${ai}internal/receipts.ts`,
    `(url.protocol === "http:" ||`,
    `(url.protocol !== "none:" ||`,
    "only-web"
  ),
  one(
    "tabs go by their place",
    `${ai}Tabs.ts`,
    "open.find((id) => state.refs[id] === ref),",
    "open[Number(ref.slice(3)) - 1],",
    "tab-names"
  ),
  one(
    "a model always goes along",
    `${ai}Tabs.ts`,
    `policy !== "never" && newest !== undefined`,
    "newest !== undefined",
    "stay-on-page"
  )
] satisfies ReadonlyArray<Break>
