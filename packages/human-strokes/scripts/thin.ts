/**
 * Writes `src/internal/recorded.ts`: some hundred strokes out of the 32,130 that the package had up to 0.3.0, where they were
 * 3 MB. `bun scripts/thin.ts FILE`, with the `data/strokes.bin.br` of `@effect-browser/human-strokes@0.3.0-beta.25`.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { brotliDecompressSync } from "node:zlib"

/** A screen shows no more than one place of the pointer in this many milliseconds. */
const tick = 16
/** Of each 10% more length, this many strokes. */
const each = 10
/** A stroke that takes longer, or goes much further than it has to, was no simple way to a target. */
const isPlain = ({ far, took, went }: { far: number; took: number; went: number }) => took <= 2000 && went <= 1.5 * far

const [, , file = ""] = process.argv
const bytes = brotliDecompressSync(readFileSync(file))
let offset = 5 // after "BOUN" and the version
const unsigned = () => {
  let value = 0
  for (let unit = 1;; unit *= 128) {
    const byte = bytes[offset++]
    if (byte === undefined) throw new Error("The file ends too early.")
    value += (byte & 127) * unit
    if (byte < 128) return value
  }
}
const signed = () => {
  const value = unsigned()
  return value % 2 === 0 ? value / 2 : -(value + 1) / 2
}
const sums = (length: number) => {
  let sum = 0
  return Array.from({ length }, () => sum += signed())
}

const ticks = unsigned()
const all = Array.from({ length: unsigned() }, () => {
  const length = unsigned()
  const [times, xs, ys] = [sums(length), sums(length), sums(length)]
  const samples = times.map((time, i) => ({ at: Math.round(time + signed() / ticks), x: xs[i]!, y: ys[i]! }))
  const last = samples.at(-1)!
  const went = samples.reduce(
    ({ sum, x, y }, to) => ({ ...to, sum: sum + Math.hypot(to.x - x, to.y - y) }),
    { sum: 0, x: 0, y: 0 }
  ).sum
  return { samples, far: Math.round(Math.hypot(last.x, last.y)), took: last.at, went }
})
if (offset !== bytes.length) throw new Error("The file goes on after its last stroke.")

/** Those of about the same length, in the order of the recordings, and of these some at even steps, so from every person. */
const alike = Map.groupBy(all.filter(isPlain), ({ far }) => Math.floor(Math.log(far) / Math.log(1.1)))
const chosen = [...alike.values()].flatMap((strokes) =>
  strokes.length <= each ? strokes : Array.from({ length: each }, (_, i) => strokes[Math.floor(i * strokes.length / each)]!)
).toSorted((a, b) => a.far - b.far)

const written = chosen.map(({ far, samples }) => {
  // From the end back, as the end has to stay.
  const kept = samples.reduceRight<typeof samples>(
    (kept, sample) => kept.length === 0 || (sample.at > 0 && kept[0]!.at - sample.at >= tick) ? [sample, ...kept] : kept,
    []
  )
  const steps = kept.map(({ at, x, y }, i) => {
    const before = kept[i - 1] ?? { at: 0, x: 0, y: 0 }
    return [at - before.at, x - before.x, y - before.y].join(",")
  })
  return [far, ...steps].join(" ")
})
const text = `/**
 * Ways that people took with the pointer, from the BOUN Mouse Dynamics Dataset by Metehan Yıldırım, Arjen Aykan Kılıç and
 * Emin Anarım, changed, under CC BY 4.0: see LICENSE-data. Written by \`scripts/thin.ts\`. After its length, a stroke has for
 * each sample the milliseconds since the one before, and the pixels to the right and down.
 */
export const recorded: string =
  "${written.join(";")}"
`
writeFileSync(join(import.meta.dirname, "../src/internal/recorded.ts"), text)
console.log(`${written.length} strokes of ${chosen[0]?.far} to ${chosen.at(-1)?.far} pixels, ${text.length} bytes`)
