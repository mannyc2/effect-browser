// @effect-diagnostics extendsNativeError:off
/** What a behaviour is, and what its test has at hand: a small web on this computer, waiting, and comparing. */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import type { Asked, Browser, Driver, Options, Page, Reason } from "./driver.ts"
import { Failure } from "./driver.ts"

/** HTML, or a function for anything else, such as an answer that comes late. */
export type Served = string | ((request: IncomingMessage, response: ServerResponse) => void | Promise<void>)
export interface Site {
  /** The site's address, such as `http://127.0.0.1:4000`. */
  readonly origin: string
  /** The same pages under another name, so for the browser another site: a frame from there gets a process of its own. */
  readonly other: string
  /** Every request so far, such as `POST /order`. */
  readonly seen: Array<string>
  /** The bodies of the requests that had one, in order. */
  readonly bodies: Array<string>
}
export interface Test {
  readonly driver: Driver
  readonly library: "old" | "new"
  readonly open: Driver["open"]
  /** Serves these pages, by path, until the test ends. Anything else is a 404. */
  readonly site: (pages: Record<string, Served>) => Promise<Site>
  /** A browser on the page at `/` of a site of these pages. */
  readonly on: <A>(
    pages: string | Record<string, Served>,
    use: (page: Page, browser: Browser, site: Site) => Promise<A>,
    options?: Options
  ) => Promise<A>
  readonly is: (got: unknown, wanted: unknown, what?: string) => void
  readonly ok: (condition: unknown, what: string) => void
  /** Fails unless `task` fails, and gives how. With `reasons`, also unless it is one of these. */
  readonly fails: (task: Promise<unknown>, ...reasons: ReadonlyArray<Reason>) => Promise<Failure>
  /** Looks again until `look` gives something true, and gives that. */
  readonly until: <A>(look: () => Promise<A> | A, what: string, within?: number) => Promise<A>
  readonly sleep: (ms: number) => Promise<void>
  /** The path of the Chrome in use. */
  readonly chrome: string
  /** Runs at the end, last first. */
  readonly after: (cleanup: () => unknown) => void
}
export interface Behaviour {
  readonly id: string
  /** What a user could notice, in the user's words. */
  readonly says: string
  /** The features of `features.ts` it belongs to. */
  readonly features: ReadonlyArray<string>
  /** Where the old library tested it. */
  readonly from: ReadonlyArray<string>
  readonly run: ((test: Test) => Promise<void>) | undefined
  /** Why it isn't ported, where it isn't. */
  readonly why?: string
  /** Milliseconds it may take. */
  readonly limit?: number
  /** How many Chromes it has open at once, if more than one. */
  readonly chromes?: number
}

export const behaviour = (
  id: string,
  says: string,
  features: ReadonlyArray<string>,
  from: ReadonlyArray<string>,
  run: (test: Test) => Promise<void>,
  options: { readonly limit?: number; readonly chromes?: number } = {}
): Behaviour => ({ id, says, features, from, run, ...options })
/** A behaviour that is listed and not ported. */
export const left = (
  id: string,
  says: string,
  features: ReadonlyArray<string>,
  from: ReadonlyArray<string>,
  why: string
): Behaviour => ({ id, says, features, from, run: undefined, why })

const show = (value: unknown) => {
  const text = JSON.stringify(value, (_, v) => v === undefined ? "(undefined)" : v)
  return text !== undefined && text.length > 900 ? `${text.slice(0, 900)}…` : text
}
export class Wrong extends Error {}
export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
/** A page with a doctype, so that no test is about quirks mode. */
export const html = (body: string, title = "Test") =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="margin:0;font:16px sans-serif">${body}</body></html>`

/** Runs one behaviour, and gives what is wrong, or nothing. */
export const attempt = async (
  { limit = 45_000, run }: Behaviour,
  driver: Driver,
  chrome: string
): Promise<string | undefined> => {
  const cleanups: Array<() => unknown> = []
  const site: Test["site"] = async (pages) => {
    const seen: Array<string> = []
    const bodies: Array<string> = []
    const server = createServer((request, response) => {
      const url = request.url ?? "/"
      seen.push(`${request.method} ${url}`)
      const chunks: Array<Buffer> = []
      request.on("data", (chunk) => chunks.push(chunk))
      request.on("end", () => {
        if (chunks.length > 0) bodies.push(Buffer.concat(chunks).toString("utf8"))
      })
      const served = pages[url] ?? pages[url.replace(/\?.*$/, "")]
      if (typeof served === "function") {
        return void Promise.resolve(served(request, response)).catch(() => response.destroy())
      }
      const answer = () => {
        if (served === undefined) response.writeHead(404, { "content-type": "text/plain" }).end("Not here")
        else {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(
            served
          )
        }
      }
      // Bun tells nothing more of a body once the answer has gone out.
      if (request.method === "POST" || request.method === "PUT") request.on("end", answer)
      else answer()
    })
    await new Promise<void>((done) => server.listen(0, () => done()))
    const { port } = server.address() as AddressInfo
    cleanups.push(() => {
      server.closeAllConnections()
      server.close()
    })
    return { origin: `http://127.0.0.1:${port}`, other: `http://localhost:${port}`, seen, bodies }
  }
  const test: Test = {
    driver,
    library: driver.name,
    chrome,
    open: driver.open,
    site,
    on: async (pages, use, options = {}) => {
      const at = await site(typeof pages === "string" ? { "/": pages } : pages)
      return driver.open(options, async (browser) => {
        await browser.page.goto(`${at.origin}/`)
        return use(browser.page, browser, at)
      })
    },
    is: (got, wanted, what = "it") => {
      if (show(got) !== show(wanted)) throw new Wrong(`${what}: got ${show(got)}, wanted ${show(wanted)}`)
    },
    ok: (condition, what) => {
      if (!condition) throw new Wrong(what)
    },
    fails: async (task, ...reasons) => {
      const failure = await task.then((value) => new Wrong(`it should have failed, and gave ${show(value)}`), (e) => e)
      if (!(failure instanceof Failure)) throw failure
      if (reasons.length > 0 && !reasons.includes(failure.reason)) {
        throw new Wrong(
          `it should have failed as ${reasons.join(" or ")}, not as ${failure.reason}: ${failure.message}`
        )
      }
      return failure
    },
    until: async (look, what, within = 10_000) => {
      const end = Date.now() + within
      for (;;) {
        const got = await look()
        if (got) return got
        if (Date.now() > end) throw new Wrong(`it never came to be so within ${within} ms: ${what}; last ${show(got)}`)
        await sleep(25)
      }
    },
    sleep,
    after: (cleanup) => cleanups.push(cleanup)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      run?.(test),
      new Promise((_, fail) => {
        timer = setTimeout(() => fail(new Wrong(`it was not done after ${limit} ms`)), limit)
      })
    ])
    return undefined
  } catch (error) {
    if (error instanceof Wrong) return error.message
    if (error instanceof Failure) return `failed as ${error.reason}${error.sent ? ", sent" : ""}: ${error.message}`
    return error instanceof Error ? (error.stack ?? error.message).split("\n").slice(0, 6).join("\n") : String(error)
  } finally {
    clearTimeout(timer)
    for (const cleanup of cleanups.reverse()) await Promise.resolve().then(cleanup).catch(() => {})
  }
}

/**
 * A guard that lets pass what it is first asked about, and nothing else of that kind. A library may ask again when the page
 * has changed meanwhile: the answer for one button is none for another.
 */
export const onlyTheFirst = () => {
  const first = new Map<string, string>()
  return async ({ address, kind, name, raw, role, text }: Asked): Promise<true | string> => {
    const { element, url } = (raw ?? {}) as { readonly element?: { readonly within?: string }; readonly url?: unknown }
    const what = JSON.stringify([role, name, text, address, element?.within, typeof url === "string" ? url : ""])
    if (!first.has(kind)) first.set(kind, what)
    return first.get(kind) === what ? true : "that is something else"
  }
}
