/**
 * Breaks one behaviour at a time in a copy of the library, and says which tests notice. A break that no test notices is a
 * behaviour that could go away unseen. `bun checks/break.ts [part of a name…]` does only some.
 */
import { $ } from "bun"
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { availableParallelism, tmpdir } from "node:os"
import { basename, join } from "node:path"
import { breaks as inCdp } from "../packages/cdp/checks/breaks.ts"

type Break = readonly [what: string, file: string, from: string, to: string]
const inBrowser: ReadonlyArray<Break> = [
  // Turns
  [
    "acts don't take turns",
    "internal/page/turns.ts",
    "turn.withPermit(owning(turn, gate.hold)(whole))",
    "owning(turn, gate.hold)(whole)"
  ],
  ["a read doesn't wait for acts", "internal/page/turns.ts", "own.has(turn) ? Effect.void : last", "Effect.void"],
  [
    "pauseUntil stops nothing",
    "internal/page/turns.ts",
    "acting.take(EVERYONE)",
    "Effect.sync(() => open.openUnsafe())"
  ],
  ["a person's own acts wait too", "internal/page/turns.ts", "own.has(gate.hold) ? inTurn(whole) : ", ""],
  // Guards
  ["guards run outside in", "internal/page/performing.ts", "yield* Hooks", "Array.reverse(yield* Hooks)"],
  ["a guard sees its own acts", "internal/page/performing.ts", "Array.drop(hooks, i + 1)", "hooks"],
  ["a refusal is ignored", "Act.ts", `passes === false ? refuse("A guard said no.") : perform`, "perform"],
  ["a guard's failure loses its words", "Act.ts", "refuse(why(cause))", `refuse("no")`],
  ["a refusal doesn't name its act", "Act.ts", "          Effect.mapError(named(act)),\n", ""],
  // Secrets
  [
    "a secret encodes as it is",
    "internal/page/actTypes.ts",
    `Redacted.isRedacted(text) ? "<redacted>" : text`,
    "Redacted.isRedacted(text) ? `${Redacted.value(text)}` : text"
  ],
  [
    "a secret shows in words",
    "Act.ts",
    `Redacted.isRedacted(text) ? "<redacted>" : quoted(text)`,
    "Redacted.isRedacted(text) ? `${Redacted.value(text)}` : quoted(text)"
  ],
  ["a password shows", "internal/document/mirror.ts", "isSecret(e) ?", "e.id ?"],
  ["a password shows once the page shows it", "internal/document/parts.ts", ") secrets.add(e)", ") return true"],
  [
    "a password written as a plain text shows",
    "internal/page/performing.ts",
    "isSecret === true && Predicate.isString(text) ? Redacted.make(text) : text",
    "isSecret === true ? text : text"
  ],
  [
    "an address shows its secrets",
    "internal/page/addresses.ts",
    "return value !== \"\" && (",
    "return name === \"\" && ("
  ],
  [
    "an address encodes with its secrets",
    "internal/page/addresses.ts",
    "encode: withoutSecrets",
    "encode: identity<string>"
  ],
  // Harm
  [
    "an act goes on though what it was for has changed",
    "internal/page/performing.ts",
    "Array.isReadonlyArrayEmpty(hooks) || isSame(act, now)",
    "true"
  ],
  ["a price that moves stops an act", "internal/page/approval.ts", "return moves ? words : name", "return name"],
  [
    "a space presses the control that has the cursor",
    "internal/testing/tab.ts",
    `/[ \\n]/.test(written(text)) ?`,
    "text === \"\" ?"
  ],
  ["a model opens the computer's files", "internal/tools/handlers.ts", "isWeb(url)\n        ?", "url\n        ?"],
  // Input
  ["an unknown key is typed", "internal/page/keys.ts", "(key) => !isKnown(key)", "() => false"],
  ["a text field can be ticked", "Page.ts", "const now = ticked(node)", "const now = HtmlLocator.checked(node)"],
  ["of two matches the first is taken", "internal/page/find.ts", "Array.isArrayNonEmpty(others)", "others.length < 0"],
  ["a disabled field is filled", "internal/document/reach.ts", `? "disabled" : undefined`, "? undefined : undefined"],
  // Tabs
  [
    "a new tab isn't set up",
    "internal/testing/tab.ts",
    "for (const setup of setups) yield*",
    "for (const setup of [...setups].slice(1)) yield*"
  ],
  [
    "the first tab isn't set up",
    "TestBrowser.ts",
    "Effect.forEach(Array.fromIterable(tabs), setup,",
    "Effect.forEach(Array.empty<Tab>(), setup,"
  ],
  ["a failed setup is ignored", "Browser.ts", "Effect.andThen(FiberSet.join(setups), Effect.never)", "Effect.never"],
  [
    "a blank tab can't be read",
    "internal/testing/tab.ts",
    `open("about:blank", "")`,
    `new shared.Window({ url: "about:blank" })`
  ],
  [
    "a command that answers is only told",
    "internal/chrome/session.ts",
    "(?!NetworkConditionsByRule)",
    ""
  ],
  ["cookies are set without waiting", "internal/chrome/session.ts", "|Cookie$", ""],
  [
    "live pictures can't be given up",
    "internal/chrome/pictures.ts",
    "yield* send(Page.startScreencast({ ...jpeg, everyNthFrame: 1 }))",
    "yield* Effect.uninterruptible(send(Page.startScreencast({ ...jpeg, everyNthFrame: 1 })))"
  ],
  [
    "a request goes on when Chrome doesn't take its answer",
    "internal/chrome/requests.ts",
    `Effect.catchCause(() => Fetch.failRequest({ requestId: event.requestId, errorReason: "Failed" })),`,
    ""
  ],
  // Requests
  ["the outermost rule answers first", "internal/page/requests.ts", "of Array.reverse(rules)", "of rules"],
  [
    "a rule that fails lets a request go on",
    "Browser.ts",
    "cause\n                ),\n                block",
    "cause\n                ),\n                pass"
  ],
  ["a route that isn't there blocks", "Browser.ts", "Cause.hasInterruptsOnly(cause) || isNoRoute(cause)", "false"],
  [
    "a rule's scope closes before its answer is read",
    "internal/testing/tab.ts",
    "Effect.scoped(Effect.flatMap(rules.answerTo(asked), read))",
    "Effect.flatMap(Effect.scoped(rules.answerTo(asked)), read)"
  ],
  [
    "a field that can only be read is filled",
    "internal/document/reach.ts",
    `if (can === "fill" && is(e, "input", "textarea") && e.readOnly) return "disabled"`,
    ""
  ],
  [
    "typing goes on in a field that can only be read",
    "internal/testing/tab.ts",
    `=== "disabled") return input`,
    `=== "never") return input`
  ],
  [
    "an act that came to nothing seems to have reached the page",
    "internal/page/performing.ts",
    "if (isMiss(act, reason)) reachedPage = false",
    ""
  ],
  ["rules answer for Chrome's own extensions", "internal/chrome/requests.ts", `"chrome-extension:"`, `"nothing"`],
  // Changes and presentation
  ["changes don't name their act", "internal/page/changes.ts", "lastAct(), restless", "undefined, restless"],
  [
    "perform overrides one's own part",
    "internal/page/unlessSet.ts",
    "around.mapUnsafe.has(part.key) ? around : ",
    ""
  ]
]

interface Report {
  readonly testResults: ReadonlyArray<{
    readonly message: string
    readonly assertionResults: ReadonlyArray<{ readonly status: string; readonly fullName: string }>
  }>
}
const here = join(import.meta.dir, "..")
const root = mkdtempSync(join(tmpdir(), "broken-"))
// One copy at the start, so that the library can be worked on meanwhile.
const whole = join(root, "whole")
for (const part of ["packages", "checks", "vitest.config.ts", "package.json"]) {
  // Another check may be building `dist`, and nothing here reads it.
  const filter = (path: string) => basename(path) !== "dist"
  cpSync(join(here, part), join(whole, part), { recursive: true, verbatimSymlinks: true, filter })
}
/** The breaks of each package, and where its tests are. */
const breaks = [
  ...inCdp.map((it) => ({ it, source: "packages/cdp/src", tests: ["packages/cdp"] })),
  ...inBrowser.map((it) => ({ it, source: "packages/browser/src", tests: ["packages/browser", "checks"] }))
]
const one = async ({ it: [what, file, from, to], source, tests }: typeof breaks[number], i: number) => {
  const copy = join(root, `${i}`)
  cpSync(whole, copy, { recursive: true, verbatimSymlinks: true })
  symlinkSync(join(here, "node_modules"), join(copy, "node_modules"))
  const path = join(copy, source, file)
  const text = readFileSync(path, "utf8")
  const places = text.split(from).length - 1
  if (places !== 1) return `NOT FOUND ${what} (${places} places)`
  writeFileSync(path, text.replace(from, () => to))
  const out = join(copy, "out.json")
  // The first test that fails is enough. The cache would be shared with whatever else runs, which may empty it.
  const options = ["--testTimeout=3000", "--bail=1", "--fsModuleCache=false", "--reporter=json", `--outputFile=${out}`]
  await $`bun --bun node_modules/.bin/vitest run ${tests} ${options}`.cwd(copy).quiet().nothrow()
  if (!existsSync(out)) return `DIDN'T RUN ${what}`
  const { testResults }: Report = JSON.parse(readFileSync(out, "utf8"))
  rmSync(copy, { recursive: true })
  const failed = testResults.flatMap(({ assertionResults }) =>
    assertionResults.filter(({ status }) => status === "failed").map(({ fullName }) => fullName)
  )
  if (failed.length > 0) return `noticed   ${what}: ${failed.join(" | ")}`
  // A file that couldn't run has noticed nothing: the break left no code, or something else is wrong.
  const broken = testResults.find(({ assertionResults, message }) => assertionResults.length === 0 && message !== "")
  return broken === undefined ? `UNNOTICED ${what}` : `DIDN'T RUN ${what}: ${broken.message.slice(0, 200)}`
}

const chosen = process.argv.slice(2)
const queue = breaks.filter(({ it: [what] }) => chosen.length === 0 || chosen.some((part) => what.includes(part)))
const results: Array<string> = []
let next = 0
const few = Math.max(2, Math.min(4, Math.floor(availableParallelism() / 2)))
await Promise.all(Array.from({ length: few }, async () => {
  for (let i = next++; i < queue.length; i = next++) {
    const break_ = queue[i]
    if (break_ !== undefined) results[i] = await one(break_, i)
  }
}))
rmSync(root, { recursive: true })
console.log(results.join("\n"))
const noticed = results.filter((result) => result.startsWith("noticed")).length
console.log(`${noticed} of ${results.length} noticed`)
if (noticed < results.length) process.exitCode = 1
