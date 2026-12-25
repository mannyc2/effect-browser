/** A Chrome of the test's own to connect to, and a relay in front of it whose connection can be slow, stall or drop. */
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { type AddressInfo, connect, createServer, type Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"

export interface Running {
  /** Where it listens: a `ws://` address, for `Options.endpoint`. */
  readonly endpoint: string
  /** Ends it at once, as a crash does. */
  readonly kill: () => void
  readonly close: () => Promise<void>
}
/** Give `close` to `test.after`. */
export const startChrome = async (path: string, args: ReadonlyArray<string> = []): Promise<Running> => {
  const profile = mkdtempSync(join(tmpdir(), "effect-browser-port-"))
  const chrome = spawn(path, [
    "--headless",
    "--no-first-run",
    "--no-default-browser-check",
    "--hide-scrollbars",
    "--mute-audio",
    "--password-store=basic",
    "--use-mock-keychain",
    "--window-size=1280,800",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    // Many Linuxes give a sandbox to an installed Chrome only.
    ...(path.includes("google-chrome") ? [] : ["--no-sandbox"]),
    ...args,
    "about:blank"
  ], { stdio: ["ignore", "ignore", "pipe"] })
  const ended = new Promise<void>((done) => chrome.once("exit", () => done()))
  const endpoint = await new Promise<string>((found, fail) => {
    let log = ""
    chrome.stderr.on("data", (chunk) => {
      log += chunk
      const [, address] = /DevTools listening on (ws:\S+)/.exec(log) ?? []
      if (address !== undefined) found(address)
    })
    chrome.once("exit", () => fail(new Error(`Chrome ended while it started: ${log}`)))
  })
  return {
    endpoint,
    kill: () => void chrome.kill("SIGKILL"),
    close: async () => {
      chrome.kill("SIGKILL")
      await ended
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
}

export interface Relay {
  readonly endpoint: string
  /** Milliseconds that everything takes each way, from now on. */
  delay: number
  /** Nothing gets through until `resume`, in the directions given. Nothing is lost. */
  readonly pause: (...directions: ReadonlyArray<"to Chrome" | "from Chrome">) => void
  readonly resume: () => void
  /** Breaks the connection. Chrome goes on, and takes new ones. */
  readonly drop: () => void
  readonly close: () => void
}
export const relay = async (endpoint: string, delay = 0): Promise<Relay> => {
  const to = new URL(endpoint)
  const open = new Set<Socket>()
  const stopped = new Set<string>()
  let waiting: Array<() => void> = []
  const pass = (from: Socket, into: Socket, direction: "to Chrome" | "from Chrome") => {
    // One after the other, so nothing overtakes what was sent before it.
    let last = Promise.resolve()
    from.on("data", (chunk) => {
      const due = Date.now() + self.delay
      last = last.then(async () => {
        const left = due - Date.now()
        if (left > 0) await new Promise((done) => setTimeout(done, left))
        while (stopped.has(direction)) await new Promise<void>((done) => waiting.push(done))
        if (!into.destroyed) into.write(chunk)
      })
    })
    from.on("close", () => into.destroy())
    from.on("error", () => into.destroy())
  }
  const server = createServer((client) => {
    const chrome = connect(Number(to.port), to.hostname)
    client.setNoDelay(true)
    chrome.setNoDelay(true)
    for (const socket of [client, chrome]) {
      open.add(socket)
      socket.on("close", () => open.delete(socket))
    }
    pass(client, chrome, "to Chrome")
    pass(chrome, client, "from Chrome")
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()))
  const { port } = server.address() as AddressInfo
  const resume = () => {
    stopped.clear()
    const all = waiting
    waiting = []
    for (const go of all) go()
  }
  const drop = () => {
    for (const socket of open) socket.destroy()
  }
  const self: Relay = {
    endpoint: `ws://127.0.0.1:${port}${to.pathname}`,
    delay,
    pause: (...directions) => {
      for (const direction of directions.length > 0 ? directions : ["to Chrome", "from Chrome"]) stopped.add(direction)
    },
    resume,
    drop,
    close: () => {
      resume()
      drop()
      server.close()
    }
  }
  return self
}
