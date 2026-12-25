/** Functions sent to a page, as the bundlers leave them. */
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { wrapperIn } from "../src/internal/page/source.ts"

it("knows what a bundler wraps functions in to keep their names", () => {
  const made = [
    `() => {\n  const named = () => "";\n  return named;\n}`,
    `()=>{let e=()=>"";return e}`,
    `() => {\n  const named = /* @__PURE__ */ __name(() => "", "named");\n  return named;\n}`,
    `()=>{let n=a(()=>"","named");return n}`,
    "()=>$t(()=>``,`named`)",
    `function(){var n=o(function(){return""},"named");return n}`
  ]
  assert.deepStrictEqual(Array.map(made, wrapperIn), ["__name", "__name", "__name", "a", "$t", "o"])
})
