/**
 * Writes `src/domains` anew from the protocol files of `devtools-protocol`: one file for each domain, with Chrome's own words.
 * For a newer protocol: `bun add --exact devtools-protocol@latest && bun run generate`.
 */
import { $ } from "bun"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { questions } from "../src/internal/questions.ts"

interface Said {
  readonly name: string
  readonly description?: string
  readonly experimental?: boolean
  readonly deprecated?: boolean
}
interface Command extends Said {
  readonly parameters?: ReadonlyArray<{ readonly optional?: boolean }>
  readonly returns?: ReadonlyArray<unknown>
}
interface Domain extends Omit<Said, "name"> {
  readonly domain: string
  readonly commands?: ReadonlyArray<Command>
  readonly events?: ReadonlyArray<Command>
}

const here = join(import.meta.dirname, "..")
const source = join(import.meta.dirname, "../node_modules/devtools-protocol")
const { version } = await Bun.file(join(source, "package.json")).json()
const domains: ReadonlyArray<Domain> = (await Promise.all(
  ["browser_protocol", "js_protocol"].map((file) => Bun.file(join(source, `json/${file}.json`)).json())
)).flatMap((protocol) => protocol.domains).sort((a, b) => a.domain.localeCompare(b.domain))

const words = (said: Omit<Said, "name">, ...more: ReadonlyArray<string>) => {
  const lines = [
    ...(said.description ?? "").split("\n"),
    ...more,
    ...(said.deprecated ? ["@deprecated"] : []),
    ...(said.experimental ? ["@experimental"] : [])
  ].map((line) => line.trimEnd().replaceAll("*/", "*\\/")).filter((line, i, all) => line !== "" || i < all.length - 1)
  const said_ = lines.filter((line) => line !== "")
  if (said_.length === 0) return ""
  return said_.length === 1
    ? `/** ${said_[0]} */\n`
    : `/**\n${lines.map((line) => ` * ${line}`.trimEnd()).join("\n")}\n */\n`
}
const capital = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

/** What is switched off by asking for none. `Fetch.disable` would lose a request that is about to be told of. */
const lists: Readonly<Record<string, string>> = {
  "Fetch.enable": "patterns",
  "PerformanceTimeline.enable": "eventTypes"
}
/**
 * What ends what a command began, if it takes nothing, so that a closing scope can send it. Where the program has ended it by
 * then, for what that gives, Chrome refuses this one, and nobody hears of it.
 */
const endOf = ({ commands = [], domain }: Domain, { name }: Command): string | undefined => {
  const method = `${domain}.${name}`
  if (lists[method] !== undefined) return `{ method: "${method}", params: { ${lists[method]}: [] } }`
  const end = name === "enable" ? "disable" : method === "Tracing.start" ? "end" : name.replace(/^start/, "stop")
  const ends = commands.find((other) => other.name === end && end !== name)
  return ends !== undefined && ends.parameters === undefined ? `{ method: "${domain}.${end}", params: {} }` : undefined
}

const written = (domain: Domain) => {
  const used = new Set<string>()
  const use = (name: string) => (used.add(name), name)
  const commands = (domain.commands ?? []).map((command) => {
    const method = `${domain.domain}.${command.name}`
    const type = `Protocol.${domain.domain}.${capital(command.name)}`
    const { parameters = [], returns } = command
    const params = parameters.length === 0
      ? "[]"
      : `[params${parameters.every(({ optional }) => optional) ? "?" : ""}: ${type}Request]`
    const types = `<${params}, ${returns === undefined ? "void" : `${type}Response`}>`
    const end = endOf(domain, command)
    return end === undefined
      ? `${words(command)}export const ${command.name} = /*#__PURE__*/ ${use("command")}${types}("${method}"${
        returns === undefined ? ", true" : ""
      })\n`
      : `${
        words(
          command,
          "",
          "It stays on until the scope closes, or longer if another part of the program has it on too."
        )
      }export const ${command.name} = /*#__PURE__*/ ${use("keptOn")}${types}("${method}", ${end}${
        returns === undefined ? ", true" : ""
      })\n`
  })
  const events = (domain.events ?? []).map((event) => {
    const method = `${domain.domain}.${event.name}`
    const params = event.parameters === undefined ? "void" : `Protocol.${method.replace(/\w+$/, capital)}Event`
    const isQuestion = method in questions
    const more = isQuestion ? ["", `Chrome waits for an answer: \`Cdp.answer(${method}, …)\`.`] : []
    return `${words(event, ...more)}export const ${event.name} = /*#__PURE__*/ ${
      use(isQuestion ? "question" : "event")
    }<"${method}", ${params}>("${method}")\n`
  })
  const body = [...commands, ...events].join("\n")
  return [
    `${words(domain, "", `Written by scripts/generate.ts from devtools-protocol ${version}. Don't edit it.`)}`,
    body.includes("Protocol.") && /[<: ]Protocol\./.test(body)
      ? `import type { Protocol } from "devtools-protocol"\n`
      : "",
    used.size === 0 ? "" : `import { ${[...used].sort().join(", ")} } from "../internal/definitions.ts"\n`,
    "\n",
    body || "export {}\n"
  ].join("")
}

const folder = join(here, "src/domains")
rmSync(folder, { recursive: true, force: true })
for (const domain of domains) await Bun.write(join(folder, `${domain.domain}.ts`), written(domain))
await Bun.write(
  join(here, "src/index.ts"),
  [
    "/** Everything by one name each. A program that uses two commands bundles two commands. Written by scripts/generate.ts. */\n",
    `export * as Cdp from "./Cdp.ts"\n`,
    ...domains.map(({ domain }) => `export * as ${domain} from "./domains/${domain}.ts"\n`),
    `export * as TestCdp from "./TestCdp.ts"\n`,
    `/** The types of everything that the protocol names, such as \`Protocol.Network.Response\`. */\n`,
    `export type { Protocol } from "devtools-protocol"\n`
  ].join("")
)
const telling = domains.flatMap(({ commands = [], domain }) =>
  commands.filter(({ returns }) => returns !== undefined).map(({ name }) => `${domain}.${name}`)
)
await Bun.write(
  join(here, "src/internal/telling.ts"),
  `/** The commands whose answer says something, for \`TestCdp\`. Written by scripts/generate.ts. */
export const telling: ReadonlySet<string> = /*#__PURE__*/ new Set(${JSON.stringify(telling)})\n`
)
await $`bun --bun node_modules/.bin/dprint fmt "packages/cdp/src/**/*.ts"`.cwd(join(here, "../..")).quiet()
const count = (all: "commands" | "events") => domains.reduce((sum, domain) => sum + (domain[all]?.length ?? 0), 0)
console.log(
  `devtools-protocol ${version}: ${domains.length} domains, ${count("commands")} commands, ${count("events")} events`
)
