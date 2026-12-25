import type { Break } from "../break.ts"

const walk = "browser/src/walk/internal"
/** The context of an element counts for nothing. */
const anywhere = {
  file: `${walk}/choose.ts`,
  from: "if (value !== undefined && repeated === 0) return [];",
  to: ""
}
const theFirst = {
  file: `${walk}/choose.ts`,
  from: "return top.length === 1 && only !== undefined",
  to: "return only !== undefined"
}

export default [
  {
    name: "what failed is recorded too",
    edits: [{
      file: `${walk}/record.ts`,
      from: `event._tag === "Action" && event.ok && event.value`,
      to: `event._tag === "Action" && event.value`
    }],
    fails: ["walk.recorded"]
  },
  {
    name: "a short memory",
    edits: [{ file: "browser/src/Browser.ts", from: "options.eventHistory ?? 4096", to: "options.eventHistory ?? 32" }],
    fails: ["walk.recorded-long"]
  },
  {
    name: "what is typed is kept",
    edits: [
      { file: `${walk}/record.ts`, from: `value._tag === "Type" ? { ...value, text: "" } : value`, to: "value" },
      {
        file: "browser/src/Action.ts",
        from: "const secret = !revealed || value.options?.secret === true;",
        to: "const secret = false;"
      }
    ],
    fails: ["walk.typed-not-kept", "walk.secret-not-kept"]
  },
  {
    name: "a kept walk isn't looked at",
    edits: [
      { file: `${walk}/data.ts`, from: "  action: ReplayAction,", to: "  action: Schema.Any as typeof ReplayAction," },
      {
        file: `${walk}/execute.ts`,
        from: "if (!Schema.is(Step.fields.action)(step.action))",
        to: "if (step.action === undefined)"
      }
    ],
    fails: ["walk.saved"]
  },
  {
    name: "surroundings don't count",
    edits: [anywhere],
    fails: [
      "walk.gone",
      "walk.gone-by-heading",
      "walk.gone-long-row",
      "walk.next-step-late",
      "walk.another-item",
      "walk.gone-nested"
    ]
  },
  {
    name: "surroundings don't count, and the first will do",
    edits: [anywhere, { file: `${walk}/choose.ts`, from: "score += repeated;", to: "" }, theFirst],
    fails: [
      "walk.order",
      "walk.order-numbered",
      "walk.added",
      "walk.added-by-heading",
      "walk.as-cards",
      "walk.exact-first",
      "walk.twice",
      "walk.unchanged-by-heading",
      "walk.column"
    ]
  },
  {
    name: "only what is in view",
    edits: [{
      file: `${walk}/targets.ts`,
      from: `    scope: "document",`,
      to: `    scope: "viewport",`
    }],
    fails: ["walk.moved"]
  },
  {
    name: "a page is only where it was",
    edits: [{
      file: `${walk}/execute.ts`,
      from: ": URL.parse(url)?.origin === origin)",
      to: ": url === recorded)"
    }],
    fails: ["walk.moved-address"]
  },
  {
    name: "looks only once, and waits for nothing",
    edits: [
      { file: `${walk}/targets.ts`, from: "times: 8,", to: "times: 0," },
      { file: `${walk}/execute.ts`, from: "? page.ready(options.settle)", to: "? Effect.void" }
    ],
    fails: ["walk.slow"]
  },
  {
    name: "looks for a long time",
    edits: [{ file: `${walk}/targets.ts`, from: "times: 8,", to: "times: 80," }],
    fails: ["walk.bounded"]
  },
  {
    name: "a cover is no hindrance",
    edits: [
      {
        file: "browser/src/internal/input/targets.inpage.ts",
        from: "if (hit !== null && !receives(element, hit))",
        to: "if (hit === undefined)"
      },
      { file: `${walk}/targets.ts`, from: "reached?.ref === ref ? at : undefined", to: "at" }
    ],
    fails: ["walk.covered"]
  },
  {
    name: "a name doesn't count",
    edits: [{ file: `${walk}/targets.ts`, from: "    name: subject.name,", to: "" }, theFirst, anywhere],
    fails: ["walk.renamed", "walk.replayed", "walk.gone-long-name", "walk.added-field"]
  },
  {
    name: "a secret goes into any field",
    edits: [{
      file: "browser/src/internal/input/edit.inpage.ts",
      from: "(secret && !isSecret(element)\n            ?",
      to: "(secret && element === null\n            ?"
    }],
    fails: ["walk.password"]
  },
  {
    name: "a point stays where it was",
    edits: [
      {
        file: `${walk}/targets.ts`,
        from: "recorded === undefined || recorded.width <= 0 || recorded.height <= 0",
        to: "point !== undefined"
      },
      { file: `${walk}/targets.ts`, from: "reached?.ref === ref ? at : undefined", to: "at" }
    ],
    fails: ["walk.canvas"]
  },
  {
    name: "a text goes to the cursor",
    edits: [{
      file: `${walk}/execute.ts`,
      from: "into:\n                step.subject === undefined ? undefined : (yield* locate(page, step.subject)).ref,",
      to: "into: undefined,"
    }],
    fails: ["walk.focus", "walk.focus-safe"]
  },
  {
    name: "how something was clicked isn't kept",
    edits: [{
      file: `${walk}/record.ts`,
      from: "const value = action.value;",
      to: `const value = action.value._tag === "Click" ? { ...action.value, options: undefined } : action.value;`
    }],
    fails: ["walk.every-kind"]
  },
  {
    name: "a text takes the place of the one before",
    edits: [{
      file: `${walk}/execute.ts`,
      from:
        "text: step.input === undefined ? action.text : text,\n            options: {\n              ...action.options,",
      to:
        "text: step.input === undefined ? action.text : text,\n            options: {\n              ...action.options, replace: true,"
    }],
    fails: ["walk.adds-to"]
  },
  {
    name: "an address without its secret is as good",
    edits: [{
      file: `${walk}/record.ts`,
      from: `value._tag === "Goto" && value.url.includes(redacted)`,
      to: `value._tag === "Goto" && value.url === ""`
    }],
    fails: ["walk.addresses"]
  },
  {
    name: "any site will do",
    edits: [{
      file: `${walk}/execute.ts`,
      from: "urls.some((recorded) => sameSite(url, recorded))",
      to: "url !== undefined || urls.length > 0"
    }],
    fails: ["walk.other-site", "walk.other-site-next", "walk.arrives-late-alike", "walk.never-arrives"]
  },
  {
    name: "nothing is waited for between two acts",
    edits: [
      {
        file: `${walk}/execute.ts`,
        from: "urls.some((recorded) => sameSite(url, recorded))",
        to: "url !== undefined || urls.length > 0"
      },
      { file: `${walk}/targets.ts`, from: "times: 8,", to: "times: 0," },
      { file: `${walk}/execute.ts`, from: "options.settle !== false &&", to: "options.settle === null &&" }
    ],
    fails: ["walk.arrives-late", "walk.saves-late"]
  },
  {
    name: "a text is asked for when it is needed",
    edits: [{
      file: `${walk}/execute.ts`,
      from: `if (!restoring && typeof from === "number") {`,
      to: "if (index_ < 0) {"
    }, {
      file: `${walk}/execute.ts`,
      from: "const receipts: Array<Receipt> = [];",
      to: "const receipts: Array<Receipt> = [];\n  const index_ = 0;"
    }],
    fails: ["walk.texts-first"]
  },
  {
    name: "a ticked box is clicked again",
    edits: [{
      file: `${walk}/execute.ts`,
      from: `if (held) return yield* receipt("skipped");`,
      to: `if (held && index < 0) return yield* receipt("skipped");`
    }],
    fails: ["walk.skips", "walk.skips-and-keys"]
  },
  {
    name: "what may have been done is done again",
    edits: [{
      file: `${walk}/execute.ts`,
      from: `const unresolved = input === "unknown" && !repeatable(step);`,
      to: "const unresolved = false;"
    }],
    fails: ["walk.once"]
  },
  {
    name: "what may have been done counts as not done",
    edits: [{
      file: `${walk}/execute.ts`,
      from: `error.value.dispatched) {
        input = "unknown";`,
      to: `error.value.dispatched) {
        input = "unsent";`
    }],
    fails: ["walk.may-be-done"]
  },
  {
    name: "nothing is done again",
    edits: [{
      file: `${walk}/execute.ts`,
      from: `["Goto", "Hover", "Scroll", "Select"].includes(step.action._tag) ||`,
      to: `["Hover", "Scroll", "Select"].includes(step.action._tag) ||`
    }],
    fails: ["walk.repeatable"]
  },
  {
    name: "it always begins at the beginning",
    edits: [{
      file: `${walk}/execute.ts`,
      from: `const start = typeof from === "number" ? from : from.step;`,
      to: "const start = 0;"
    }],
    fails: ["walk.where-it-stopped"]
  },
  {
    name: "a text for no field is refused",
    edits: [{
      file: `${walk}/execute.ts`,
      from: "  for (let index = start; index < until; index++) {",
      to: `  for (const name of Object.keys(options.inputs ?? {}))
    if (!plan.steps.slice(start).some((step) => step.input === name))
      return yield* new ReplayError({ step: start, input: "unsent", receipts, reason: invalid(name) });
  for (let index = start; index < until; index++) {`
    }],
    fails: ["walk.same-texts"]
  },
  {
    name: "it ends once the page is at rest",
    edits: [{
      file: `${walk}/execute.ts`,
      from: `return yield* receipt(expected === undefined ? "taken" : "verified");`,
      to: `yield* Stillness.wait(page, { still: "content", quiet: "300 millis", timeout: "20 seconds" });
    return yield* receipt(expected === undefined ? "taken" : "verified");`
    }],
    fails: ["walk.live-page"]
  },
  {
    name: "a copy hidden from the outline counts",
    edits: [{
      file: "browser/src/internal/reading/walk.inpage.ts",
      from: `element.getAttribute("aria-hidden") === "true"`,
      to: `element.tagName === ""`
    }],
    fails: ["walk.hidden-twin"]
  },
  {
    name: "all words around count",
    edits: [{
      file: "browser/src/internal/reading/context.inpage.ts",
      from: "textBeside(element, scope, true)",
      to: "textBeside(element, scope, false)"
    }],
    fails: ["walk.words-after"]
  },
  {
    name: "what is written in an editor counts",
    edits: [{
      file: "browser/src/internal/reading/context.inpage.ts",
      from: "(isHtml(parent) && parent.isContentEditable) ||",
      to: ""
    }],
    fails: ["walk.editor"]
  },
  {
    name: "after a stop there is nothing left",
    edits: [{
      file: `${walk}/execute.ts`,
      from: `const start = typeof from === "number" ? from : from.step;`,
      to: `const start = typeof from === "number" ? from : until;`
    }],
    fails: ["walk.texts-then"]
  }
] satisfies ReadonlyArray<Break>
