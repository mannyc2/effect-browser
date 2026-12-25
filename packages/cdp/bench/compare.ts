/**
 * Compares this library with two others, on Node and on Bun: `bun bench/compare.ts [rounds]`. The figures are the best of the
 * rounds, as whatever else the computer does only adds to them.
 */
import { $ } from "bun"

const rounds = Number(process.argv[2] ?? 5)
const libraries = ["@effect-browser/cdp", "chrome-remote-interface", "puppeteer-core"]
const parts = [
  "a command after another (µs)",
  "100 commands at once (ms)",
  "100,000 events (ms)",
  "an answer of 10 MB (ms)"
]

const server = Bun.spawn(["bun", `${import.meta.dir}/server.ts`], { stdout: "pipe" })
const { value } = await server.stdout.getReader().read()
const url = new TextDecoder().decode(value).trim()

for (const runtime of ["node", "bun"]) {
  const times = new Map(libraries.map((library) => [library, new Array<ReadonlyArray<number>>()]))
  // One after another in turns, so that a slow moment of the computer is shared by all.
  for (let round = 0; round < rounds; round++) {
    for (const library of libraries) {
      times.get(library)?.push(await $`${runtime} ${import.meta.dir}/client.ts ${library} ${url}`.json())
    }
  }
  console.log(`\n| ${runtime} | ${libraries.join(" | ")} | against the faster |`)
  console.log(`| --- | ${libraries.map(() => "---:").join(" | ")} | ---: |`)
  parts.forEach((part, i) => {
    const [ours = 0, ...others] = libraries.map((library) =>
      Math.min(...(times.get(library) ?? []).map((all) => all[i] ?? 0))
    )
    const share = ours / Math.min(...others) - 1
    console.log(
      `| ${part} | ${[ours, ...others].map((ms) => ms.toFixed(ms < 10 ? 2 : 0)).join(" | ")} | ${share > 0 ? "+" : ""}${
        Math.round(share * 100)
      }% |`
    )
  })
}
server.kill()
