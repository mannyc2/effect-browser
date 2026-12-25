/** Says how large each part of the library is, in words, texts and signs, as lines can be made longer. It fails nothing. */
import { Glob } from "bun"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"

const root = join(import.meta.dirname, "..")
const token = /\/\/.*|\/\*[^]*?\*\/|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|[\w$]+|=>|[=!]==|[?|&]{2}|\?\.|\.{3}|\S/g
const sizeOf = (text: string) => (text.match(token) ?? []).filter((found) => !/^\/[/*]/.test(found)).length
const linesOf = (text: string) =>
  text.replace(/^\s*(\/\/.*|\/\*[^]*?\*\/)\s*$/gm, "").split("\n").filter((line) => line.trim() !== "").length

const parts = new Map<string, readonly [tokens: number, lines: number]>()
for (const file of [...new Glob("packages/*/src/**/*.ts").scanSync(root)].toSorted()) {
  const text = readFileSync(join(root, file), "utf8")
  for (const part of [dirname(file), "all"]) {
    const [tokens, lines] = parts.get(part) ?? [0, 0]
    parts.set(part, [tokens + sizeOf(text), lines + linesOf(text)])
  }
}
const all = parts.get("all")
parts.delete("all")
for (const [part, [tokens, lines]] of [...parts, ["all", all ?? [0, 0]] as const]) {
  console.log(`${part.padEnd(40)} ${tokens} tokens in ${lines} lines`)
}
