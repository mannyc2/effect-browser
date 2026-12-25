/**
 * Runs one behaviour in a process of its own, for one that changes what the whole process shares, such as the clock:
 * `alone` gives a body that does so, and in that process runs the behaviour itself.
 */
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { attempt, type Behaviour, type Test, Wrong } from "./harness.ts"

const isAlone = process.env["PORT_ALONE"] === "yes"
export const alone =
  (group: string, id: string, run: (test: Test) => Promise<void>) => async (t: Test): Promise<void> => {
    if (isAlone) return run(t)
    const child = spawn(t.library === "old" ? "node" : "bun", [
      ...(t.library === "old" ? ["--no-warnings"] : []),
      fileURLToPath(import.meta.url),
      t.library,
      group,
      id,
      t.chrome
    ], { env: { ...process.env, PORT_ALONE: "yes" }, stdio: ["ignore", "pipe", "pipe"] })
    t.after(() => child.kill("SIGKILL"))
    let said = ""
    child.stdout.on("data", (chunk) => said += chunk)
    child.stderr.on("data", (chunk) => said += chunk)
    await new Promise((done) => child.on("exit", done))
    const [, answer] = /^ALONE (.*)$/m.exec(said) ?? []
    if (answer === undefined) throw new Wrong(`its process ended without an answer: ${said.slice(-600)}`)
    const { wrong } = JSON.parse(answer) as { wrong: string | null }
    if (wrong !== null) throw new Wrong(wrong)
  }

const answer = async () => {
  const [library, group, id, chrome = ""] = process.argv.slice(2)
  const { driver } = await import(`./${library}.ts`)
  const { default: all }: { default: ReadonlyArray<Behaviour> } = await import(`./groups/${group}.ts`)
  const wrong = await attempt(all.find((one) => one.id === id)!, driver(chrome), chrome)
  console.log(`ALONE ${JSON.stringify({ wrong: wrong ?? null })}`)
  process.exit(0)
}
// Not awaited, as the group that it brings imports this module itself.
if (isAlone && process.argv[1] === fileURLToPath(import.meta.url)) void answer()
