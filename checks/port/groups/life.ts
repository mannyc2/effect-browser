// @effect-diagnostics unknownInEffectCatch:off
/** A browser's life: starting it, keeping one for days, what is left once a program has ended, and the made-up one for tests. */
import { type ChildProcess, execFile, spawn } from "node:child_process"
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { type AddressInfo, connect, createServer, type Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { startChrome } from "../chrome.ts"
import { behaviour, html, left, type Test } from "../harness.ts"

// A program in a process of its own

interface Program {
  readonly child: ChildProcess
  readonly said: () => string
  readonly ready: () => Promise<unknown>
  /** Whether it came to its end within so many milliseconds. */
  readonly ended: (within?: number) => Promise<boolean>
  /** The processes that it started, and those that these did. */
  readonly started: () => ReadonlyArray<number>
  /** What it has left in its folder for temporary files. */
  readonly files: () => ReadonlyArray<string>
}
const isAlive = (pid: number): boolean => {
  try {
    // One that has ended and that nobody has asked for yet is no longer alive.
    return !/^\d+ \(.*\) [ZX]/s.test(readFileSync(`/proc/${pid}/stat`, "utf8"))
  } catch {
    return false
  }
}
const under = (pid: number): ReadonlyArray<number> => {
  const children = new Map<number, Array<number>>()
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue
    try {
      const [, parent] = /^\d+ \(.*\) \S (\d+)/s.exec(readFileSync(`/proc/${name}/stat`, "utf8")) ?? []
      children.set(Number(parent), [...children.get(Number(parent)) ?? [], Number(name)])
    } catch { /* it has just ended */ }
  }
  const all: Array<number> = []
  const visit = (one: number) => {
    for (const child of children.get(one) ?? []) {
      all.push(child)
      visit(child)
    }
  }
  visit(pid)
  return all
}
/** Its folder for temporary files has a short name, as `/tmp` does, unless given another. */
const program = (t: Test, what: string, address?: string, chrome = t.chrome, name = "port-"): Program => {
  const folder = mkdtempSync(join(tmpdir(), name))
  const child = spawn(t.library === "old" ? "node" : "bun", [
    ...(t.library === "old" ? ["--no-warnings"] : []),
    fileURLToPath(new URL("../program.ts", import.meta.url)),
    t.library,
    chrome,
    what,
    ...(address === undefined ? [] : [address])
  ], { env: { ...process.env, TMPDIR: folder }, stdio: ["ignore", "pipe", "pipe"] })
  let said = ""
  child.stdout!.on("data", (chunk) => said += chunk)
  child.stderr!.on("data", (chunk) => said += chunk)
  const over = new Promise<true>((done) => child.on("exit", () => done(true)))
  const known = new Set<number>()
  const started = () => {
    if (child.exitCode === null && child.signalCode === null) { for (const pid of under(child.pid!)) known.add(pid) }
    return [...known]
  }
  t.after(async () => {
    started()
    child.kill("SIGKILL")
    for (const pid of known) if (isAlive(pid)) process.kill(pid, "SIGKILL")
    await t.sleep(200)
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  return {
    child,
    said: () => said,
    ready: () =>
      t.until(() => said.includes("READY"), "the program has its page", 20_000).catch((e) => {
        throw new Error(`${e.message}: ${said.slice(-500)}`)
      }),
    ended: (within = 15_000) => Promise.race([over, t.sleep(within).then(() => false)]),
    started,
    files: () => readdirSync(folder)
  }
}
/** That nothing of a program that has ended still runs, and that no file of it is left. */
const leavesNothing = async (t: Test, one: Program, how: string) => {
  t.ok(one.started().length > 0 || how.startsWith("canceled"), `${how}: it had started a Chrome`)
  await t.until(() => one.started().every((pid) => !isAlive(pid)), `${how}: every process of it has ended`, 6000)
  // A Chrome that was killed can't take its own away, and nobody else knows of them.
  const files = one.files().filter((name) => how !== "Chrome died" || !/^\.?com\.google\.Chrome\./.test(name))
  t.is(files, [], `${how}: files left behind`)
}

const ends = [
  behaviour(
    "life.leaves-nothing",
    "Once a program has ended, or failed, no Chrome of it runs on, and its files are gone",
    ["A1", "A2"],
    ["Supervisor.runtime.test.ts:113", "Chromium.test.ts:52"],
    async (t) => {
      for (const what of ["end", "fail"]) {
        const one = program(t, what)
        await t.until(() => one.started().length > 1 || one.said().includes("ENDED"), "it starts a Chrome", 20_000)
        await one.ready()
        t.ok(await one.ended(), `${what}: it ends`)
        t.ok(
          one.said().includes(what === "end" ? "ENDED Success" : "ENDED Failure"),
          `${what}: ${one.said().slice(-300)}`
        )
        await leavesNothing(t, one, what)
      }
    }
  ),
  behaviour(
    "life.leaves-nothing-long-name",
    "Takes its files away also where the folder for temporary files has a long name",
    ["A1", "A2"],
    ["Chromium.test.ts:52"],
    async (t) => {
      const one = program(t, "end", undefined, t.chrome, "effect-browser-port-life-")
      await t.until(() => one.started().length > 1 || one.said().includes("ENDED"), "it starts a Chrome", 20_000)
      await one.ready()
      t.ok(await one.ended(), "it ends")
      await leavesNothing(t, one, "end")
    }
  ),
  behaviour(
    "life.interrupted",
    "A program that is told to stop, by Ctrl-C or by its host, ends its Chrome first and takes its files away",
    ["A1", "A2"],
    ["Chromium.test.ts:52", "Supervisor.runtime.test.ts:292"],
    async (t) => {
      for (const signal of ["SIGINT", "SIGTERM"] as const) {
        const one = program(t, "stay")
        await one.ready()
        one.started()
        one.child.kill(signal)
        t.ok(await one.ended(), `${signal}: it ends`)
        await leavesNothing(t, one, signal)
      }
    }
  ),
  ...([["killed", "SIGKILL", "is killed, as for want of memory"], [
    "terminal-closed",
    "SIGHUP",
    "ends with its terminal"
  ]] as const)
    .map(([id, signal, how]) =>
      behaviour(
        `life.${id}`,
        `When a program ${how}, its Chrome doesn't run on without it`,
        ["A1", "A2"],
        ["Chromium.test.ts:52", "Supervisor.runtime.test.ts:292"],
        async (t) => {
          const one = program(t, "stay")
          await one.ready()
          t.ok(one.started().length > 0, "it has started a Chrome")
          one.child.kill(signal)
          t.ok(await one.ended(), "it ends")
          await t.until(() => one.started().every((pid) => !isAlive(pid)), "its Chrome has ended too", 8000)
        }
      )
    ),
  behaviour(
    "life.canceled-start",
    "A program that gives up while its browser starts leaves no Chrome and no files",
    ["A1", "A2"],
    ["Supervisor.runtime.test.ts:113", "Connector.test.ts:152"],
    async (t) => {
      for (const after of [1, 40, 100, 200]) {
        const one = program(t, "give-up", String(after))
        while (!one.said().includes("ENDED")) {
          one.started()
          if (!isAlive(one.child.pid!)) break
          await t.sleep(5)
        }
        t.ok(await one.ended(), `${after} ms: it ends`)
        await leavesNothing(t, one, `canceled after ${after} ms`)
      }
    }
  ),
  behaviour(
    "life.stuck-end",
    "A program ends, and its Chrome with it, though a page is stuck in its own script or asks before it is left",
    ["A2"],
    ["Supervisor.runtime.test.ts:292"],
    async (t) => {
      const site = await t.site({
        "/stuck": html("<script>onload = () => setTimeout(() => { for (;;); }, 0)</script>"),
        "/asks": html(
          "<script>onload = () => setTimeout(() => confirm('Sure?'), 0); onbeforeunload = () => 'x'</script>"
        )
      })
      for (const path of ["stuck", "asks"]) {
        const one = program(t, "stay", `${site.origin}/${path}`)
        await t.until(() => site.seen.includes(`GET /${path}`), "it is there", 20_000)
        await t.sleep(1500)
        one.started()
        one.child.kill("SIGINT")
        t.ok(await one.ended(), `${path}: it ends`)
        await leavesNothing(t, one, path)
      }
    }
  ),
  behaviour(
    "life.chrome-dies",
    "When Chrome itself dies, the program hears of it, and can end without leaving files",
    ["A2", "A9"],
    ["Browser.test.ts:330"],
    async (t) => {
      const one = program(t, "lost")
      await one.ready()
      const main = one.started().find((pid) => {
        const command = readFileSync(`/proc/${pid}/cmdline`, "utf8")
        return command.includes("--remote-debugging") && !command.includes("--type=")
      })
      t.ok(main !== undefined, "its Chrome is found")
      process.kill(main!, "SIGKILL")
      await t.until(() => one.said().includes("LOST"), "it hears of the loss", 5000)
      t.ok(await one.ended(), "it ends")
      await leavesNothing(t, one, "Chrome died")
    }
  ),
  behaviour(
    "life.signals",
    "Starting a browser doesn't take over what the program does when it is told to stop",
    ["A1"],
    ["Chromium.test.ts:52"],
    async (t) => {
      const one = program(t, "signals")
      await one.ready()
      t.ok(one.said().includes("SIGNALS true"), "as many listeners as before")
      t.ok(await one.ended(), "it ends")
    }
  )
]

// Starting one

/** Starts this in place of a Chrome, and gives what the program is told then. */
const starting = async (t: Test, path: string): Promise<string> => {
  const how = async (): Promise<unknown> => {
    if (t.library === "old") return t.open({ old: { executablePath: path } }, async () => {})
    const { Chromium } = await import("@effect-browser/chromium")
    const { NodeServices } = await import("@effect/platform-node")
    const { Page } = await import("effect-browser")
    const Effect = await import("effect/Effect")
    const ChildProcess = await import("effect/process/ChildProcess")
    return Effect.runPromise(Page.title.pipe(
      Effect.provide(Chromium.layerCommand(ChildProcess.make(path, ["--headless"]))),
      Effect.provide(NodeServices.layer)
    ))
  }
  const ended = how().then(() => "it started", (e) => String(e?.message ?? e))
  return Promise.race([ended, t.sleep(20_000).then(() => "it waits still")])
}
const script = (t: Test, body: string): string => {
  const folder = mkdtempSync(join(tmpdir(), "effect-browser-port-script-"))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const path = join(folder, "chrome.sh")
  writeFileSync(path, `#!/bin/sh\n${body}\n`)
  chmodSync(path, 0o755)
  return path
}
const starts = [
  behaviour(
    "life.two",
    "Two browsers at once are apart: what one is told, such as a cookie, the other doesn't know",
    ["A1"],
    ["Chromium.test.ts:64"],
    async (t) => {
      const site = await t.site({ "/": html("<h1>One</h1>") })
      await t.open({}, (one) =>
        t.open({}, async (two) => {
          for (const { page } of [one, two]) await page.goto(`${site.origin}/`)
          await one.page.evaluate(() => {
            document.cookie = "who=ada"
            localStorage.setItem("who", "ada")
          })
          const knows = () => [document.cookie, localStorage.getItem("who")]
          t.is(await one.page.evaluate(knows), ["who=ada", "ada"])
          t.is(await two.page.evaluate(knows), ["", null])
          t.ok(one.page.id !== two.page.id, "the pages have names of their own")
        }))
    },
    { chromes: 2 }
  )
]
const cannot = behaviour(
  "life.cannot-start",
  "When Chrome isn't there, or ends as it starts, the program is told so at once",
  ["A1"],
  ["Chromium.test.ts:32"],
  async (t) => {
    const nowhere = await starting(t, "/nowhere/chrome")
    t.ok(nowhere.includes("/nowhere/chrome"), `it names the path that isn't there: ${nowhere}`)
    const broken = await starting(t, script(t, "echo 'error while loading libnss3.so' >&2; exit 127"))
    t.ok(!/^it (started|waits)/.test(broken), `one that fails isn't started: ${broken}`)
    const ended = await starting(t, script(t, "exit 0"))
    t.ok(!/^it (started|waits)/.test(ended), `one that just ends isn't started: ${ended}`)
  }
)

// Keeping one for long

/** Hands connections on to Chrome, and counts them. */
const passage = async (t: Test, endpoint: string) => {
  const to = new URL(endpoint)
  const open = new Set<Socket>()
  const server = createServer((client) => {
    const chrome = connect(Number(to.port), to.hostname)
    open.add(client)
    for (const [one, other] of [[client, chrome], [chrome, client]] as const) {
      one.on("data", (chunk) => void other.write(chunk))
      one.on("error", () => {})
      one.on("close", () => {
        open.delete(client)
        other.destroy()
      })
    }
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()))
  const drop = () => {
    for (const socket of open) socket.destroy()
  }
  t.after(() => {
    drop()
    server.close()
  })
  return { endpoint: `ws://127.0.0.1:${(server.address() as AddressInfo).port}${to.pathname}`, open, drop }
}
/** The browser that a part of a program has at the moment. `number` counts those that were opened. */
interface Held {
  readonly number: number
  readonly title: () => Promise<string>
}
interface Keeper {
  /** Runs `work` in the browser of the moment. Gives what it gives, or `lost` where that browser went before. */
  readonly within: <A>(work: (held: Held) => Promise<A>, options?: Within) => Working<A>
  readonly change: () => Promise<void>
  /** How many were opened so far, and which of their connections are open. */
  readonly opened: () => number
  readonly drop: (number: number) => void
  readonly open: () => ReadonlyArray<number>
}
interface Within {
  /** Runs in the same browser once the work is over, however it ended. */
  readonly last?: (held: Held) => Promise<unknown>
  readonly wait?: number
}
interface Working<A> extends Promise<A | "lost"> {
  readonly cancel: () => Promise<void>
}
interface Keeping {
  /** Runs before the browser of this number opens. A failure of it is one of opening. */
  readonly opening?: (number: number) => Promise<void>
}
/** One Chrome, to which each browser that is opened has a connection of its own, so that one can be lost without the others. */
const keeping = async <A>(t: Test, options: Keeping, use: (keeper: Keeper) => Promise<A>): Promise<A> => {
  const chrome = await startChrome(t.chrome)
  t.after(chrome.close)
  const passages: Array<Awaited<ReturnType<typeof passage>>> = []
  let opened = 0
  const next = async (): Promise<{ number: number; endpoint: string }> => {
    const number = ++opened
    const own = await passage(t, chrome.endpoint)
    passages[number] = own
    await options.opening?.(number)
    return { number, endpoint: own.endpoint }
  }
  const about = {
    opened: () => opened,
    drop: (number: number) => passages[number]?.drop(),
    open: () => passages.flatMap((one, number) => (one?.open.size ?? 0) > 0 ? [number] : [])
  }
  const working = (Effect: any, Fiber: any, run: (effect: any) => any, effect: any): Working<any> => {
    const fiber = run(effect)
    const done = Effect.runPromise(Fiber.join(fiber)) as Promise<any>
    done.catch(() => {})
    return Object.assign(done, { cancel: () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => {}) })
  }
  if (t.library === "old") {
    return t.driver.open({ endpoint: chrome.endpoint }, async ({ lib }) => {
      const { Cdp, Effect, Exit, Fiber, Schedule, Scope, Supervisor } = lib as any
      const scope = Effect.runSync(Scope.make())
      const supervisor = await Effect.runPromise(
        Supervisor.make({
          reopen: Schedule.recurs(5),
          open: () =>
            Effect.gen(function*() {
              const { endpoint, number } = yield* Effect.tryPromise({ try: next, catch: (error: unknown) => error })
              const browser = yield* Cdp.make({ endpoint })
              return { value: { browser, number }, lost: browser.disconnected }
            })
        }).pipe(Scope.provide(scope))
      )
      const keeper: Keeper = {
        ...about,
        within: (work, { last, wait } = {}) =>
          working(
            Effect,
            Fiber,
            Effect.runFork,
            supervisor.use(({ value: { browser, number } }: any) =>
              Effect.gen(function*() {
                const page = yield* browser.newPage()
                const held = { number, title: () => Effect.runPromise(page.title) }
                const done = Effect.tryPromise({ try: () => work(held), catch: (error: unknown) => error })
                return yield* last === undefined ? done : Effect.ensuring(done, Effect.promise(() => last(held)))
              }), wait === undefined ? undefined : { wait }).pipe(
                Effect.catchTag("Superseded", () => Effect.succeed("lost")),
                // What failed because of the loss may say so first.
                Effect.catchTag("BrowserError", () => Effect.succeed("lost"))
              )
          ),
        change: () => Effect.runPromise(supervisor.rotate())
      }
      try {
        return await use(keeper)
      } finally {
        await Effect.runPromise(Scope.close(scope, Exit.void))
      }
    })
  }
  const { Browser, Page } = await import("effect-browser")
  const Effect = await import("effect/Effect")
  const Exit = await import("effect/Exit")
  const Fiber = await import("effect/Fiber")
  const { FetchHttpClient } = await import("effect/http")
  const Layer = await import("effect/Layer")
  const Logger = await import("effect/Logger")
  const Scope = await import("effect/Scope")
  const numbers = new WeakMap<object, number>()
  const provider = Layer.unwrap(
    Effect.map(
      Effect.tryPromise({
        try: next,
        catch: (error) => error
      }),
      ({ endpoint, number }) =>
        Layer.tap(Browser.layerUrl(endpoint), (services) =>
          Effect.sync(() => {
            numbers.set((services as any).mapUnsafe.get(Browser.Browser.key), number)
          }))
    )
  ).pipe(Layer.provide(FetchHttpClient.layer))
  const scope = Effect.runSync(Scope.make())
  const kept = await Effect.runPromise(Browser.keep(provider).pipe(Scope.provide(scope)))
  const keeper: Keeper = {
    ...about,
    within: (work, { last, wait } = {}) => {
      const whole = Effect.gen(function*() {
        const number = numbers.get(yield* Browser.Browser) ?? 0
        const page = yield* Page.Page
        const held = {
          number,
          title: () => Effect.runPromise(Effect.provideService(Page.title, Page.Page, page))
        }
        const done = Effect.tryPromise({ try: () => work(held), catch: (error) => error })
        return yield* last === undefined ? done : Effect.ensuring(done, Effect.promise(() => last(held)))
      }).pipe(
        Browser.untilLost,
        Effect.map((given) => typeof given === "object" && given !== null && "_tag" in given ? "lost" as const : given),
        Effect.provide(kept.get),
        // As its README has it, a program tries again itself. The old library has a schedule for that.
        Effect.retry({ times: 5, while: (error) => String(error).includes("not yet") }),
        Effect.provide(Logger.layer([]))
      )
      return working(Effect, Fiber, Effect.runFork, wait === undefined ? whole : Effect.timeout(whole, wait))
    },
    change: () => Effect.runPromise(kept.refresh)
  }
  try {
    return await use(keeper)
  } finally {
    await Effect.runPromise(Scope.close(scope, Exit.void))
  }
}
const forever = () => new Promise<never>(() => {})
const number = async ({ number, title }: Held) => {
  await title()
  return number
}

const long = [
  behaviour(
    "life.next",
    "When the browser is lost, the work in it ends as lost, and all parts of a program go on in one new browser",
    ["A2", "I1"],
    ["Supervisor.runtime.test.ts:237", "Supervisor.runtime.test.ts:409"],
    (t) =>
      keeping(t, {}, async (keeper) => {
        const parts = [keeper.within(forever), keeper.within(forever)]
        t.is(await Promise.all([keeper.within(number), keeper.within(number)]), [1, 1])
        for (const lost of [1, 2]) {
          const working = lost === 1 ? parts : [keeper.within(forever), keeper.within(forever)]
          await t.sleep(300)
          keeper.drop(lost)
          t.is(await Promise.all(working), ["lost", "lost"], "the work")
          t.is(await Promise.all([keeper.within(number), keeper.within(number)]), [lost + 1, lost + 1], "the next")
        }
        t.is(keeper.opened(), 3, "browsers")
      })
  ),
  behaviour(
    "life.change",
    "A program can change to a new browser, though the old one works: what comes next is in the new one, and the old one ends",
    ["A2"],
    ["Supervisor.runtime.test.ts:143", "Supervisor.runtime.test.ts:237"],
    (t) =>
      keeping(t, {}, async (keeper) => {
        const old = keeper.within(forever)
        t.is(await keeper.within(number), 1)
        await keeper.change()
        t.is(await keeper.within(number), 2)
        await old.cancel()
        await t.until(() => keeper.open().join() === "2", "only the connection to the new one is open")
        t.is(await keeper.within(number), 2)
        t.is(keeper.opened(), 2, "browsers")
      })
  ),
  behaviour(
    "life.late-loss",
    "When a browser that was replaced already is lost, the parts in the new one, and those to come, keep that",
    ["A2"],
    ["Supervisor.runtime.test.ts:237"],
    (t) =>
      keeping(t, {}, async (keeper) => {
        const old = keeper.within(forever)
        t.is(await keeper.within(number), 1)
        await keeper.change()
        const next = keeper.within(async (held) => {
          await t.sleep(1500)
          return number(held)
        })
        await t.until(() => keeper.open().includes(2), "the new one is open")
        await t.sleep(300)
        keeper.drop(1)
        t.is(await old, "lost", "the work in the old one")
        t.is(await keeper.within(number), 2, "what comes after the loss")
        t.is(await next, 2, "the work in the new one")
        t.is(keeper.opened(), 2, "browsers")
      })
  ),
  behaviour(
    "life.cleanup-first",
    "Work that is stopped can still use its browser to clean up, and only then does the browser end",
    ["A2"],
    ["Supervisor.runtime.test.ts:237", "Supervisor.runtime.test.ts:465"],
    async (t) => {
      const cleaned: Array<string> = []
      await keeping(t, {}, async (keeper) => {
        const last = async (held: Held) => {
          await t.sleep(300)
          cleaned.push(`${held.number} ${await held.title().then(() => "open", () => "gone")}`)
        }
        const canceled = keeper.within(forever, { last })
        await keeper.within(number)
        await t.sleep(200)
        await canceled.cancel()
        t.is(cleaned, ["1 open"], "canceled")
        const replaced = keeper.within(forever, { last })
        await t.sleep(300)
        await keeper.change()
        t.is(await keeper.within(number), 2)
        await replaced.cancel().catch(() => {})
        t.is(cleaned, ["1 open", "1 open"], "replaced")
      })
    }
  ),
  behaviour(
    "life.open-again",
    "When a browser can't be opened at first, trying again opens one, and so it does later after a loss",
    ["A2"],
    ["Supervisor.runtime.test.ts:143", "Supervisor.runtime.test.ts:175", "Supervisor.runtime.test.ts:514"],
    (t) =>
      keeping(t, {
        opening: async (number) => {
          if (number === 1 || number === 3) throw new Error("not yet")
        }
      }, async (keeper) => {
        t.is(await keeper.within(number), 2)
        keeper.drop(2)
        await t.sleep(300)
        t.is(await keeper.within(number), 4)
      })
  ),
  behaviour(
    "life.wait-apart",
    "One who gives up waiting for a browser that is slow to open doesn't take it from another who waits",
    ["A2"],
    ["Supervisor.runtime.test.ts:207", "Supervisor.runtime.test.ts:326"],
    (t) =>
      keeping(t, { opening: () => t.sleep(1500) }, async (keeper) => {
        const hasty = keeper.within(number, { wait: 300 })
        const patient = keeper.within(number)
        t.ok(await hasty.then(() => false, () => true), "the hasty one gives up")
        const got = await Promise.race([patient, t.sleep(8000).then(() => "none")])
        t.ok(typeof got === "number", `the patient one gets a browser: ${got}`)
        t.is(await keeper.within(number), got, "the same as those to come")
        await t.until(() => keeper.open().length === 1, "one connection is open")
      })
  ),
  behaviour(
    "life.end-early",
    "A program that ends while its browser opens, or whose own cleanup fails, leaves no browser open",
    ["A2"],
    ["Supervisor.runtime.test.ts:113", "Supervisor.runtime.test.ts:348"],
    async (t) => {
      let open: Keeper["open"] = () => []
      await keeping(t, { opening: () => t.sleep(600) }, async (keeper) => {
        open = keeper.open
        const waiting = keeper.within(number)
        await t.sleep(200)
        void waiting.cancel()
      })
      await t.sleep(700)
      await t.until(() => open().length === 0, "ended while it opened: no connection is left")
      await keeping(t, {}, async (keeper) => {
        open = keeper.open
        const failing = keeper.within(number, { last: () => Promise.reject(new Error("cleanup failed")) })
        t.ok(await failing.then(() => false, () => true), "the failed cleanup is told")
        t.is(await keeper.within(number), 1, "the browser stays")
      })
      await t.until(() => open().length === 0, "its cleanup failed: no connection is left")
    }
  )
]

// The made-up browser for tests

/** One element of a made-up page of the old library's, which is given as data. */
interface Seeded {
  readonly key: string
  readonly role: string
  readonly name: string
  readonly disabled?: boolean
  readonly hidden?: boolean
  readonly editable?: boolean
  readonly secret?: boolean
}
/** What a test does with a page, made up or real. Failures are told as words. */
interface Made {
  readonly click: (role: string, name: string) => Promise<string>
  readonly fill: (role: string, name: string, text: string) => Promise<string>
  readonly press: (keys: string) => Promise<string>
  readonly goto: (url: string) => Promise<string>
  readonly text: () => Promise<string>
  readonly url: () => Promise<string>
  /** What the fields hold, by their labels. */
  readonly held: () => Promise<Record<string, string>>
  /** Finds one now, and gives a way to click it later. */
  readonly keep: (role: string, name: string) => Promise<() => Promise<string>>
  readonly close: () => Promise<string>
}
const told: Record<string, string> = {
  NotActionable: "not usable",
  NotUsable: "not usable",
  NotFound: "not found",
  StaleRef: "not found",
  Closed: "page gone",
  PageGone: "page gone",
  BrowserLost: "page gone",
  NotLoaded: "not loaded",
  NavigationFailed: "not loaded"
}
const word = (error: any): string => {
  const reason = error?.reason?._tag ?? error?.raw?.reason?._tag ?? error?._tag
  return told[reason] ?? `${reason}: ${error?.message}`
}
/** The same page, made up: from HTML by the new library, and from data by the old one, which has no HTML there. */
const madeUp = async (
  t: Test,
  site: Record<string, string>,
  seeds: ReadonlyArray<Seeded>,
  use: (page: Made, acts: () => Promise<string>) => Promise<void>
) => {
  const [first] = Object.keys(site)
  if (t.library === "old") {
    return t.driver.open({ endpoint: await anyChrome(t) }, async ({ lib }) => {
      const { Effect, Exit, Scope, Snapshot, testing } = lib as any
      const run = (effect: any): Promise<any> => Effect.runPromise(effect)
      const how = (effect: any): Promise<string> =>
        run(Effect.match(effect, { onSuccess: () => "done", onFailure: word }))
      const scope = Effect.runSync(Scope.make())
      const elements = seeds.map((
        { disabled = false, editable = false, hidden = false, key, name, role, secret = false }
      ) => ({
        key,
        editable,
        secret,
        visible: !hidden,
        text: name,
        state: { disabled },
        subject: { role, name, tag: role === "textbox" ? "input" : "button", context: {} },
        box: { x: 10, y: 10, width: 100, height: 30 }
      }))
      const test = await run((testing.TestPage ?? testing).make({ url: first, elements }).pipe(Scope.provide(scope)))
      const { page } = test
      const ref = async (name: string) =>
        (await run(Snapshot.find(page, { name, scope: "document" })).catch(() => []))[0]?.ref ?? "e9999"
      const click = async (_: string, name: string) => how(page.click(await ref(name)))
      await use({
        click,
        fill: async (_, name, text) =>
          how(
            page.type(text, {
              into: await ref(name),
              ...(seeds.find((one) => one.name === name)?.secret && { secret: true })
            })
          ),
        press: (keys) => how(page.press(keys)),
        goto: (url) => how(Effect.andThen(page.goto(url), test.document({ url, elements }))),
        text: () => run(Effect.match(Snapshot.read(page), { onSuccess: ({ text }: any) => text, onFailure: word })),
        url: () => run(page.url),
        held: async () => ({}),
        keep: async (_, name) => {
          const kept = await ref(name)
          return () => how(page.click(kept))
        },
        close: () => how(page.close)
      }, async () => JSON.stringify([await run(test.actions), await run(page.recentEvents)]))
      await run(Scope.close(scope, Exit.void))
    })
  }
  const { Locator, Page, TestBrowser } = await import("effect-browser")
  const Effect = await import("effect/Effect")
  const Exit = await import("effect/Exit")
  const Layer = await import("effect/Layer")
  const Scope = await import("effect/Scope")
  const scope = Effect.runSync(Scope.make())
  const context = await Effect.runPromise(Layer.buildWithScope(TestBrowser.layer(site), scope))
  const run = <A>(effect: any): Promise<A> => Effect.runPromise(Effect.provideContext(effect, context as any) as any)
  const how = (effect: any): Promise<string> => run(Effect.match(effect, { onSuccess: () => "done", onFailure: word }))
  const by = (role: string, name: string) =>
    role === "textbox" ? Locator.label(name) : Locator.role(role as any, { name })
  const read = (effect: any): Promise<string> =>
    run(Effect.match(effect, { onSuccess: (text) => String(text), onFailure: word }))
  await how(Page.goto(first!))
  await use({
    click: (role, name) => how(Page.click(by(role, name))),
    fill: (role, name, text) => how(Page.fill(by(role, name), text)),
    press: (keys) => how(Page.press(keys)),
    goto: (url) => how(Page.goto(url)),
    text: () => read(Page.text),
    url: () => read(Page.url),
    held: async () =>
      Object.fromEntries(
        (await run<ReadonlyArray<any>>(Page.find(Locator.role("textbox")))).map((
          { name, props }
        ) => [name, props.value ?? ""])
      ),
    keep: async (role, name) => {
      const [node] = await run<ReadonlyArray<any>>(Page.find(by(role, name)))
      return () => how(Page.click(node))
    },
    close: () => how(Page.close)
  }, () => run<ReadonlyArray<string>>(TestBrowser.acts).then((acts) => acts.join("\n")))
  await Effect.runPromise(Scope.close(scope, Exit.void))
}
/** The old library's driver opens a browser before it gives its modules, so it gets one. */
const anyChrome = async (t: Test) => {
  const chrome = await startChrome(t.chrome)
  t.after(chrome.close)
  return chrome.endpoint
}
const page = "https://shop.example/"
const buttons = `<button>Save</button><button disabled>Blocked</button><button style="display:none">Secret</button>
  <label>Note <input value="as it is" readonly></label><label>Name <input></label><label>Pin <input type="password"></label>`
const seeds: ReadonlyArray<Seeded> = [
  { key: "save", role: "button", name: "Save" },
  { key: "blocked", role: "button", name: "Blocked", disabled: true },
  { key: "secret", role: "button", name: "Secret", hidden: true },
  { key: "note", role: "textbox", name: "Note" },
  { key: "name", role: "textbox", name: "Name", editable: true },
  { key: "pin", role: "textbox", name: "Pin", editable: true, secret: true }
]

/** What a real page of forms and links does, by what is done to it: `Made`'s functions, over the driver's page. */
const real = (own: any): Made => {
  const how = (what: Promise<unknown>) => what.then(() => "done", (e) => word(e))
  const by = (role: string, name: string) => role === "textbox" ? { label: name } : { role, name }
  return {
    click: (role, name) => how(own.click(by(role, name))),
    fill: (role, name, text) => how(own.fill(by(role, name), text)),
    press: (keys) => how(own.press(keys)),
    goto: (url) => how(own.goto(url)),
    text: () => own.text(),
    url: () => own.url(),
    held: () =>
      own.evaluate(() =>
        Object.fromEntries(
          Array.from(
            document.querySelectorAll("label"),
            (label) => [label.innerText.trim(), (label.querySelector("input") as HTMLInputElement).value]
          )
        )
      ),
    keep: async (role, name) => {
      const [found] = await own.find(by(role, name))
      return () => how(own.click(found))
    },
    close: () => how(own.close())
  }
}
/** Pages whose elements do something without a script, what is done there, and where that leads or what a field then holds. */
type Case = readonly [body: string, does: (page: Made) => Promise<unknown>, comesTo: string]
const forms: Record<string, Case> = {
  "a form is sent by its button": [
    `<form action="/found"><label>Q <input name=q></label><button name=by value=me>Go</button></form>`,
    async (page) => {
      await page.fill("textbox", "Q", "a b")
      await page.click("button", "Go")
    },
    "/found?q=a+b&by=me"
  ],
  "Enter sends a form with a button": [
    `<form action="/found"><label>Q <input name=q></label><label>R <input name=r></label><button>Go</button></form>`,
    async (page) => {
      await page.fill("textbox", "Q", "x")
      await page.press("Enter")
    },
    "/found?q=x&r="
  ],
  "Enter doesn't send a form of two fields without a button": [
    `<form action="/found"><label>Q <input name=q></label><label>R <input name=r></label></form>`,
    async (page) => {
      await page.fill("textbox", "Q", "x")
      await page.press("Enter")
    },
    "/"
  ],
  "a form that lacks a required field isn't sent": [
    `<form action="/found"><label>Q <input name=q></label><label>R <input name=r required></label><button>Go</button></form>`,
    async (page) => {
      await page.fill("textbox", "Q", "x")
      await page.click("button", "Go")
    },
    "/"
  ],
  "a form with a wrong address in it isn't sent": [
    `<form action="/found"><label>Mail <input name=m type=email></label><button>Go</button></form>`,
    async (page) => {
      await page.fill("textbox", "Mail", "nobody")
      await page.click("button", "Go")
    },
    "/"
  ],
  "a button of type button sends nothing": [
    `<form action="/found"><label>Q <input name=q></label><button type=button>Go</button></form>`,
    async (page) => {
      await page.click("button", "Go")
    },
    "/"
  ],
  "a button's own address goes before its form's": [
    `<form action="/other"><input type=hidden name=a value=1><button formaction="/found">Go</button></form>`,
    async (page) => {
      await page.click("button", "Go")
    },
    "/found?a=1"
  ],
  "a click on a link that leads nowhere stays": [
    `<a>Nowhere</a><label>Q <input></label>`,
    async (page) => page.fill("textbox", "Q", "x"),
    "/ {\"Q\":\"x\"}"
  ]
}
const fields: Record<string, Case> = {
  "a disabled group takes no input": [
    `<fieldset disabled><label>Q <input name=q></label></fieldset>`,
    async (page) => page.fill("textbox", "Q", "x"),
    "/ not usable {\"Q\":\"\"}"
  ],
  "a link inside the page keeps what was typed": [
    `<label>Q <input></label><a href="#there">There</a><p id=there>Here</p>`,
    async (page) => {
      await page.fill("textbox", "Q", "x")
      await page.click("link", "There")
    },
    "/#there {\"Q\":\"x\"}"
  ],
  "Backspace takes a letter away": [
    `<label>Q <input></label>`,
    async (page) => {
      await page.fill("textbox", "Q", "abc")
      await page.press("Backspace")
    },
    "/ {\"Q\":\"ab\"}"
  ],
  "Tab goes on to the next field": [
    `<label>Q <input></label><label>R <input></label>`,
    async (page) => {
      await page.fill("textbox", "Q", "a")
      await page.press("Tab")
      await page.press("b")
    },
    "/ {\"Q\":\"a\",\"R\":\"b\"}"
  ]
}
const comesTo = async (made: Made, does: (page: Made) => Promise<unknown>, wanted: string): Promise<string> => {
  const said = await does(made)
  const { hash, pathname, search } = new URL(await made.url())
  const query = search === "" && (await made.url()).endsWith("?") ? "?" : search
  const parts = [`${pathname}${query}${hash}`]
  if (typeof said === "string" && said !== "done") parts.push(said)
  if (wanted.includes("{")) parts.push(JSON.stringify(await made.held()))
  return parts.join(" ")
}

const fakes = [
  behaviour(
    "life.fake-refuses",
    "In a test's made-up page, what is disabled, read-only or hidden takes no input, just as in a real one",
    ["H1"],
    ["TestPage.contract.test.ts:302", "TestPage.contract.test.ts:400", "Page.contract.test.ts:64"],
    async (t) => {
      const tried = async (page: Made) => [
        await page.click("button", "Blocked"),
        await page.fill("textbox", "Note", "x"),
        await page.click("button", "Secret") === "done",
        await page.click("button", "Save"),
        await page.fill("textbox", "Name", "Ada")
      ]
      const wanted = ["not usable", "not usable", false, "done", "done"]
      await t.on(html(buttons), async (page) =>
        // The old library types into a read-only field for nothing, and says that it's done.
        t.is(await tried(real(page)), t.library === "old" ? wanted.with(1, "done") : wanted, "a real page"), {
        patience: 700
      })
      await madeUp(t, { [page]: html(buttons) }, seeds, async (page, acts) => {
        t.is(await tried(page), wanted, "a made-up page")
        t.ok(/Save/.test(await acts()) || t.library === "old", "what was done is told")
      })
    },
    { limit: 60_000 }
  ),
  behaviour(
    "life.fake-gone",
    "In a test, an element of the page before, and a closed page, can no longer be used, just as in a real one",
    ["H1"],
    ["TestPage.contract.test.ts:23", "Page.contract.test.ts:64", "TestPage.contract.test.ts:149"],
    async (t) => {
      const tried = async (page: Made, next: string) => {
        const save = await page.keep("button", "Save")
        await page.goto(next)
        const stale = await save()
        const closing = await page.close()
        return [stale, closing, await page.click("button", "Save"), await page.goto(next)]
      }
      const wanted = ["not found", "done", "page gone", "page gone"]
      if (t.library === "new") { // the old library waits half a minute to say so of a real one
        await t.on(
          { "/": html(buttons), "/next": html(buttons) },
          async (page, _, site) => t.is(await tried(real(page), `${site.origin}/next`), wanted, "a real page")
        )
      }
      await madeUp(
        t,
        { [page]: html(buttons), [`${page}next`]: html(buttons) },
        seeds,
        async (made) => t.is(await tried(made, `${page}next`), wanted, "a made-up page")
      )
    },
    { limit: 60_000 }
  ),
  behaviour(
    "life.fake-secrets",
    "What a test tells of the acts has no password that was typed, and no token of an address",
    ["H1"],
    ["TestPage.contract.test.ts:190"],
    async (t) => {
      await madeUp(t, { [page]: html(buttons), [`${page}next`]: html(buttons) }, seeds, async (made, acts) => {
        t.is(await made.fill("textbox", "Pin", "hush-1234"), "done")
        t.is(await made.goto(`${page}next?token=hush-5678&ticker=ETH`), "done")
        const all = await acts()
        t.ok(!all.includes("hush"), `it shows a secret: ${all}`)
        t.ok(all.includes("ticker=ETH"), `it has the address: ${all}`)
      })
    }
  ),
  ...([["forms", "forms and links lead to where they do", forms], [
    "fields",
    "keys and links leave in the fields what they do",
    fields
  ]] as const)
    .map(([id, what, cases]) =>
      behaviour(
        `life.fake-${id}`,
        `In a test, ${what} in a real browser`,
        ["H1"],
        ["TestPage.contract.test.ts:302", "Page.contract.test.ts:64"],
        async (t) => {
          const wrong: Array<string> = []
          for (const [name, [body, does, wanted]] of t.library === "new" ? Object.entries(cases) : []) {
            const site = { [page]: html(body), [`${page}found`]: html("Found"), [`${page}other`]: html("Other") }
            await madeUp(t, site, [], async (made) => {
              const got = await comesTo(made, does, wanted)
              if (got !== wanted) wrong.push(`made up, ${name}: ${got}, not ${wanted}`)
            })
          }
          await t.open({}, async (browser) => {
            for (const [name, [body, does, wanted]] of Object.entries(cases)) {
              const site = await t.site({ "/": html(body), "/found": html("Found"), "/other": html("Other") })
              await browser.page.goto(`${site.origin}/`)
              const got = await comesTo(real(browser.page), does, wanted)
              if (got !== wanted) wrong.push(`real, ${name}: ${got}, not ${wanted}`)
            }
          })
          t.is(wrong, [])
        },
        { limit: 90_000 }
      )
    )
]

const listed = [
  behaviour(
    "life.sandbox",
    "Chromium starts in its sandbox, or doesn't start and says that this is why",
    ["A1"],
    ["Chromium.test.ts:32"],
    async (t) => {
      const folder = mkdtempSync(join(tmpdir(), "effect-browser-port-sandbox-"))
      t.after(() => rmSync(folder, { recursive: true, force: true }))
      const said = await new Promise<string>((done) =>
        execFile(
          t.chrome,
          ["--headless", "--dump-dom", `--user-data-dir=${folder}`, "about:blank"],
          { timeout: 20_000 },
          (_, __, said) => done(said)
        )
      )
      const isRefused = /sandbox/i.test(said)
      const how = async (): Promise<unknown> => {
        if (t.library === "old") return t.open({ old: { sandbox: true } }, async () => {})
        process.env["CHROMIUM_PATH"] = t.chrome
        const { Chromium } = await import("@effect-browser/chromium")
        const { NodeServices } = await import("@effect/platform-node")
        const { Page } = await import("effect-browser")
        const Effect = await import("effect/Effect")
        return Effect.runPromise(
          Page.title.pipe(Effect.provide(Chromium.layer), Effect.provide(NodeServices.layer))
        )
      }
      const told = await how().then(() => "it started", (error) => String(error?.message ?? error))
      t.ok(isRefused ? /sandbox/i.test(told) : told === "it started", `sandbox refused: ${isRefused}, told: ${told}`)
    }
  ),
  left("life.replace-by-time", "A browser is replaced after a time, though it works", ["A2"], [
    "Supervisor.model.test.ts:420"
  ], "with the new library that is Effect.timeoutOption around the work, and `life.change` has the rest"),
  left("life.states", "A program can follow how its browsers open, fail and close", ["A2"], [
    "Supervisor.runtime.test.ts:26",
    "Supervisor.runtime.test.ts:72"
  ], "a stream of the old supervisor's own"),
  left("life.release-told", "Whether a hosted browser was really ended is told", ["A2", "I1"], [
    "Supervisor.runtime.test.ts:72"
  ], "belongs to the provider, which isn't built yet for the new library"),
  left("life.spans", "What a later browser does isn't traced as part of the call that started the first", ["A2"], [
    "Supervisor.runtime.test.ts:409"
  ], "a detail of traces"),
  left("life.fake-loss", "A test can end its made-up browser, to see how a program copes", ["H1"], [
    "TestPage.contract.test.ts:149",
    "TestPage.contract.test.ts:361",
    "TestPage.contract.test.ts:429"
  ], "the new library's made-up browser is never lost, and has no way to be"),
  behaviour(
    "life.fake-fail",
    "A test can have one act on its made-up page fail as if it may have been done, or hold it, and the next one works",
    ["H1"],
    ["TestPage.contract.test.ts:86", "TestPage.contract.test.ts:302", "TestPage.contract.test.ts:343"],
    async (t) => {
      const wanted = [true, true, "done"]
      const what = "whether the failed one may have been done, whether the held one waits, and how it ends"
      if (t.library === "old") {
        return t.driver.open({ endpoint: await anyChrome(t) }, async ({ lib }) => {
          const { BrowserError, Effect, Fiber, Snapshot, testing } = lib as any
          const save = {
            key: "save",
            editable: false,
            secret: false,
            visible: true,
            text: "Save",
            state: { disabled: false },
            subject: { role: "button", name: "Save", tag: "button", context: {} },
            box: { x: 10, y: 10, width: 100, height: 30 }
          }
          const got = await Effect.runPromise(Effect.scoped(Effect.gen(function*(): any {
            const test = yield* (testing.TestPage ?? testing).make({ url: page, elements: [save] })
            const [{ ref }] = yield* Snapshot.find(test.page, { name: "Save" })
            const reason = new BrowserError.Timeout({ millis: 10 })
            yield* test.failNext(new BrowserError.BrowserError({ operation: "click", reason, dispatched: true }))
            const failed = yield* Effect.flip(test.page.click(ref))
            const hold = yield* test.holdNext()
            const click = yield* Effect.forkChild(test.page.click(ref))
            yield* hold.entered
            const waits = click.pollUnsafe() === undefined
            yield* hold.release
            yield* Fiber.join(click)
            return [failed.dispatched, waits, "done"]
          })))
          t.is(got, wanted, what)
        })
      }
      const { Act, Locator, Page, PageError, TestBrowser }: any = await import("effect-browser")
      const Deferred: any = await import("effect/Deferred")
      const Effect: any = await import("effect/Effect")
      const Fiber: any = await import("effect/Fiber")
      const got = await Effect.runPromise(
        Effect.gen(function*(): any {
          yield* Page.goto(page)
          const click = Page.click(Locator.role("button", { name: "Save" }))
          const reason = new PageError.PageGone({ because: "crashed" })
          const error = new PageError.PageError({ tried: "click", reason, reachedPage: true })
          const failed = yield* Effect.flip(Act.transform(click, () => Effect.fail(error)))
          const entered = yield* Deferred.make()
          const release = yield* Deferred.make()
          const held = Act.transform(click, (perform: any) =>
            Deferred.succeed(entered, undefined).pipe(
              Effect.andThen(Deferred.await(release)),
              Effect.andThen(perform)
            ))
          const fiber = yield* Effect.forkChild(held)
          yield* Deferred.await(entered)
          const waits = fiber.pollUnsafe() === undefined
          yield* Deferred.succeed(release, undefined)
          yield* Fiber.join(fiber)
          return [failed.reachedPage, waits, "done"]
        }).pipe(Effect.provide(TestBrowser.layer({ [page]: html(buttons) })))
      )
      t.is(got, wanted, what)
    }
  ),
  left("life.fake-changes", "A test can give a page a history of changes and pictures", ["H1"], [
    "TestPage.contract.test.ts:232"
  ], "data of the old library's own shape"),
  left(
    "life.fake-scripts",
    "A made-up page runs no function, and says so",
    ["H1"],
    ["TestPage.contract.test.ts:190"],
    "the new one runs them on purpose, over happy-dom"
  ),
  left(
    "life.fake-clock",
    "A wait in a test goes by the test's clock",
    ["H1"],
    ["TestPage.contract.test.ts:117"],
    "Effect's own timeout does it in the new library"
  )
]

export default [...ends, ...starts, cannot, ...long, ...fakes, ...listed]
