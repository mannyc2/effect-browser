/** At most so many Chromes at once on this computer, however many of these runs go on: each holds a numbered file. */
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const folder = join(tmpdir(), "effect-browser-port-slots")
const slots = Number(process.env["AT_ONCE"] ?? process.env["PORT_CHROMES"] ?? 4)
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const take = (file: string): boolean => {
  try {
    const fd = openSync(file, "wx")
    writeSync(fd, String(process.pid))
    closeSync(fd)
    return true
  } catch {
    try {
      const pid = Number(readFileSync(file, "utf8"))
      if (pid > 0 && !isAlive(pid)) rmSync(file, { force: true })
    } catch { /* another run took it away */ }
    return false
  }
}

/** Runs `use` once as many slots are free. It takes all of them or none, so that no two runs wait for each other. */
export const withSlots = async <A>(count: number, use: () => Promise<A>): Promise<A> => {
  mkdirSync(folder, { recursive: true })
  for (;;) {
    const taken: Array<string> = []
    for (let i = 0; i < slots && taken.length < Math.min(count, slots); i++) {
      const file = join(folder, String(i))
      if (take(file)) taken.push(file)
    }
    const drop = () => {
      for (const file of taken) rmSync(file, { force: true })
    }
    if (taken.length === Math.min(count, slots)) {
      try {
        return await use()
      } finally {
        drop()
      }
    }
    drop()
    await sleep(40 + Math.random() * 60)
  }
}
