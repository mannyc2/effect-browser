/**
 * Writes `src/internal/recorded.ts`: 507 of the 32,130 strokes that this package had up to 0.3.0, in 3 MB.
 *
 *   bun packages/human-strokes/scripts/thin.ts FILE
 *
 * FILE is the `data/strokes.bin.br` of `@effect-browser/human-strokes@0.3.0-beta.25`. Nothing here is left to chance,
 * so the same file gives the same strokes.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { brotliDecompressSync, gzipSync } from "node:zlib"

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

/** Those of about the same length, in the order they were recorded. Some at even steps are then from every person. */
const alike = Map.groupBy(all.filter(isPlain), ({ far }) => Math.floor(Math.log(far) / Math.log(1.1)))
const chosen = [...alike.values()].flatMap((strokes) => {
  const step = Math.max(1, strokes.length / each)
  return Array.from({ length: Math.min(each, strokes.length) }, (_, i) => strokes[Math.floor(i * step)]!)
}).toSorted((a, b) => a.far - b.far)

const written = chosen.map(({ far, samples }) => {
  // From the end back, as the end has to stay.
  const kept = samples.reduceRight<typeof samples>((kept, sample) => {
    const [next] = kept
    return next === undefined || (sample.at > 0 && next.at - sample.at >= tick) ? [sample, ...kept] : kept
  }, [])
  const steps = kept.map(({ at, x, y }, i) => {
    const before = kept[i - 1] ?? { at: 0, x: 0, y: 0 }
    return [at - before.at, x - before.x, y - before.y].join(",")
  })
  return { count: kept.length, stroke: [far, ...steps].join(" ") }
})
const text = `/**
 * Ways that people took with the pointer, from the BOUN Mouse Dynamics Dataset by Metehan Yıldırım, Arjen Aykan Kılıç
 * and Emin Anarım, changed, under CC BY 4.0: see LICENSE-data. \`scripts/thin.ts\` wrote it. After its length, a stroke
 * has for each sample the milliseconds since the one before, and the pixels to the right and down.
 */
export const recorded: string =
  "${written.map(({ stroke }) => stroke).join(";")}"
`
writeFileSync(join(import.meta.dirname, "../src/internal/recorded.ts"), text)

const spread = (values: ReadonlyArray<number>) => {
  const sorted = values.toSorted((a, b) => a - b)
  return `${sorted[0]} to ${sorted.at(-1)}, half of them up to ${sorted[Math.floor(sorted.length / 2)]}`
}
console.log(`${all.length} strokes read, ${all.filter(isPlain).length} of them plain, ${chosen.length} written
pixels:       ${spread(chosen.map(({ far }) => far))}
milliseconds: ${spread(chosen.map(({ took }) => took))}
samples:      ${spread(written.map(({ count }) => count))}
bytes:        ${Buffer.byteLength(text)}, compressed ${gzipSync(text).length}`)
