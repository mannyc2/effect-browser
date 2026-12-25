/**
 * The release, against an npm and a GitHub made up here from their documentation: which pages open for the owner, what goes
 * out and in which order, and what a second run still does.
 */
import { assert, it } from "@effect/vitest"
import * as Alchemy from "alchemy"
import * as Alchemist from "alchemy/Alchemist"
import * as Interaction from "alchemy/Interaction"
import { inMemoryState } from "alchemy/State"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as TestClock from "effect/testing/TestClock"
import { vi } from "vitest"
import { packages, program, providers } from "../alchemy.run.ts"

vi.stubEnv("GITHUB_TOKEN", "made-up")
const [cdp, browser, chromium] = packages

interface World {
  /** Whether the owner ticks the box that has npm ask nothing for five minutes. */
  readonly ticks: boolean
  /** How CI ends, which still runs when the release first looks. Without it, nobody has pushed the commit. */
  readonly ci?: "success" | "failure"
  /** Whether the owner is there for the first page, the second and so on, counted through all runs. */
  readonly present: (page: number) => boolean
}

/** What GitHub and npm hold, and all that happened to them, in words. */
const outside = (world: World) => {
  const happened: Array<string> = []
  const published = new Set<string>()
  /** npm looks longer at the first package, so that it would be the last one out if nothing waited for it. */
  const staged = new Map<string, { readonly version: string; looksLeft: number }>()
  let remembered = false
  let polls = 0
  let pages = 0
  let code: string | undefined

  const npm = (method: string, path: string, query: URLSearchParams, headers: Record<string, string | undefined>) => {
    const done = (id: string) => `https://registry.npmjs.org/-/v1/done?authId=${id}`
    if (path.startsWith("/-/") && headers["npm-auth-type"] !== "web" && path !== "/-/stage") return [401, {}]
    if (path === "/-/v1/login") return [200, { loginUrl: "https://www.npmjs.com/login", doneUrl: done("login") }]
    if (path === "/-/v1/done") {
      if (!world.present(pages)) return [404, { message: "not found" }]
      if (polls++ % 2 === 0) return [202, {}]
      if (query.get("authId") === "login") return [200, { token: "npm_login" }]
      code = `npm_confirm_${pages}`
      return [200, { token: code }]
    }
    const [, name, version] = /^\/([^-/][^/]*)\/([^/]+)$/.exec(path) ?? []
    if (name !== undefined) return published.has(`${decodeURIComponent(name)}@${version}`) ? [200, {}] : [404, "no"]

    if (headers["authorization"] !== "Bearer npm_login") return [401, { message: "You must be logged in" }]
    if (path === "/-/stage") {
      const item = staged.get(query.get("package")!)
      if (item === undefined) return [200, { items: [], total: 0 }]
      const status = item.looksLeft-- > 0 ? { status: "validating" } : {}
      return [200, { items: [{ id: `of ${query.get("package")}`, version: item.version, ...status }], total: 1 }]
    }

    const given = headers["npm-otp"]
    if (given === undefined ? !remembered : given !== code) {
      const isNamed = headers["npm-command"] === (path.startsWith("/-/stage/") ? "stage" : "trust")
      return [
        401,
        given === undefined && isNamed
          ? { authUrl: "https://www.npmjs.com/auth/cli/confirm", doneUrl: done("confirm") }
          : { error: "You must provide a one-time pass. Upgrade your client to npm@latest in order to use 2FA." }
      ]
    }
    code = undefined
    remembered = world.ticks
    const [, trusting] = /^\/-\/package\/([^/]+)\/trust$/.exec(path) ?? []
    if (trusting !== undefined && method === "POST") {
      happened.push(`npm trusts release.yml for ${decodeURIComponent(trusting)}`)
      const claims = { repository: "mannyc2/effect-browser", environment: "npm", workflow_ref: { file: "release.yml" } }
      const added = { id: "1", type: "github", claims, permissions: ["createStagedPackage"] }
      return [200, trusting === cdp?.name ? [added] : added]
    }
    const [, approved] = /^\/-\/stage\/of%20([^/]+)\/approve$/.exec(path) ?? []
    if (approved !== undefined && method === "POST") {
      const { version, looksLeft } = staged.get(decodeURIComponent(approved))!
      if (looksLeft >= 0) return [409, { message: "still validating" }]
      const id = `${decodeURIComponent(approved)}@${version}`
      happened.push(`npm publishes ${id}`)
      published.add(id)
      return [200, {}]
    }
    return [404, { message: "not found" }]
  }

  let runs = 0
  let ciLooks = 0
  let commit = ""
  const github = (method: string, path: string, query: URLSearchParams, body: string) => {
    const run = (status: string) => ({
      id: 7,
      head_sha: commit,
      status,
      conclusion: status === "completed" ? "success" : null,
      html_url: "https://github.com/run/7"
    })
    commit = query.get("head_sha") ?? commit
    switch (`${method} ${path.replace("/repos/mannyc2/effect-browser/", "")}`) {
      case "PUT environments/npm":
        return [200, { id: 1, node_id: "1", name: "npm", html_url: "", created_at: "", updated_at: "" }]
      case "GET environments/npm/deployment-branch-policies":
        return [200, { total_count: 0, branch_policies: [] }]
      case "POST environments/npm/deployment-branch-policies":
        return [200, JSON.parse(body)]
      case "GET actions/workflows/ci.yml/runs":
        return [200, { total_count: 1, workflow_runs: world.ci ? [{ ...run("in_progress"), id: 5 }] : [] }]
      case "GET actions/runs/5":
        return [200, ciLooks++ < 3 ? run("in_progress") : { ...run("completed"), conclusion: world.ci }]
      case "GET actions/workflows/release.yml/runs":
        return [200, { total_count: 0, workflow_runs: runs === 0 ? [] : [run("completed")] }]
      case "POST actions/workflows/release.yml/dispatches":
        happened.push(ciLooks > 3 ? "GitHub builds main" : "GitHub builds main before CI has passed")
        return [200, { workflow_run_id: 7, run_url: "", html_url: "" }]
      case "GET actions/runs/7":
        if (runs++ === 0) return [200, run("in_progress")]
        packages.forEach(({ name, version }, index) => staged.set(name, { version, looksLeft: 5 - 2 * index }))
        return [200, run("completed")]
      case "GET releases":
        return [200, []]
      case "POST releases": {
        const { tag_name, target_commitish } = JSON.parse(body)
        happened.push(`GitHub releases ${tag_name}${target_commitish === commit ? "" : " of another commit"}`)
        return [201, { id: 1, node_id: "1", tag_name, name: null, draft: false, prerelease: true, html_url: "" }]
      }
      default:
        return [404, { message: "Not Found" }]
    }
  }

  const client = HttpClient.make((request, url) =>
    Effect.sync(() => {
      const body = request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : ""
      const [status, answer] = url.hostname === "registry.npmjs.org"
        ? npm(request.method, url.pathname, url.searchParams, request.headers)
        : github(request.method, url.pathname, url.searchParams, body)
      return HttpClientResponse.fromWeb(request, Response.json(answer, { status: Number(status) }))
    })
  )
  const owner: Interaction.Interaction["Service"] = {
    ...Interaction.makeNonInteractive(),
    browserLogin: ({ url, waitFor }) =>
      Effect.suspend(() => {
        happened.push(`The owner sees ${url.replace("https://www.npmjs.com", "")}`)
        pages++
        return waitFor
      })
  }
  const services = Layer.mergeAll(
    Alchemist.layer(),
    Layer.succeed(HttpClient.HttpClient, client),
    Layer.succeed(Interaction.Interaction, owner)
  )
  const stack = Alchemy.Stack("effect-browser", { providers, state: inMemoryState() }, program)
  /** `bun run release`, and what has happened by the end of it. */
  const release = Effect.gen(function*() {
    happened.length = 0
    const running = yield* Effect.forkChild(Effect.scoped(
      Effect.flatMap(Alchemist.plan({ stack, stage: "test", operation: "deploy" }), Alchemist.apply)
    ))
    while (running.pollUnsafe() === undefined) {
      yield* TestClock.adjust("1 second")
      yield* TestClock.withLive(Effect.sleep("1 millis"))
    }
    const ended = yield* Fiber.await(running)
    return { happened: [...happened], failure: Exit.isFailure(ended) ? Cause.pretty(ended.cause) : undefined }
  }).pipe(Effect.provide(services))
  return { release }
}

const signIn = "The owner sees /login"
const confirm = "The owner sees /auth/cli/confirm"

it.effect("asks the owner twice, and has all packages out in order", () =>
  Effect.gen(function*() {
    const { release } = outside({ ticks: true, ci: "success", present: () => true })
    const first = yield* release
    assert.strictEqual(first.failure, undefined)
    assert.deepStrictEqual(first.happened, [
      signIn,
      confirm,
      `npm trusts release.yml for ${cdp?.name}`,
      `npm trusts release.yml for ${browser?.name}`,
      `npm trusts release.yml for ${chromium?.name}`,
      "GitHub builds main",
      `npm publishes ${cdp?.name}@${cdp?.version}`,
      `npm publishes ${browser?.name}@${browser?.version}`,
      `npm publishes ${chromium?.name}@${chromium?.version}`,
      `GitHub releases v${browser?.version}`
    ])
  }))

it.effect("does nothing once the versions are out", () =>
  Effect.gen(function*() {
    const { release } = outside({ ticks: true, ci: "success", present: () => true })
    yield* release
    assert.deepStrictEqual(yield* release, { happened: [], failure: undefined })
  }))

it.effect("opens one page at a time for an owner who wants to be asked each time", () =>
  Effect.gen(function*() {
    const { release } = outside({ ticks: false, ci: "success", present: () => true })
    const { happened, failure } = yield* release
    assert.strictEqual(failure, undefined)
    const asked = happened.map((what) =>
      what === signIn || what === confirm ? "page" : what.split(" ").slice(0, 2).join(" ")
    )
    assert.deepStrictEqual(asked, [
      ...["page", "page", "npm trusts", "page", "npm trusts", "page", "npm trusts", "GitHub builds"],
      ...["page", "npm publishes", "page", "npm publishes", "page", "npm publishes", "GitHub releases"]
    ])
  }))

it.effect("goes on where it stopped when the owner went away", () =>
  Effect.gen(function*() {
    const { release } = outside({ ticks: false, ci: "success", present: (page) => page !== 7 })
    const first = yield* release
    assert.include(first.failure, "Nobody used npm's page")
    assert.deepStrictEqual(first.happened.slice(-2), [`npm publishes ${browser?.name}@${browser?.version}`, confirm])
    assert.deepStrictEqual(yield* release, {
      happened: [
        signIn,
        confirm,
        `npm publishes ${chromium?.name}@${chromium?.version}`,
        `GitHub releases v${browser?.version}`
      ],
      failure: undefined
    })
  }))

it.effect("hands nothing to npm where CI has failed or never ran", () =>
  Effect.gen(function*() {
    for (const world of [{ ci: "failure" as const }, {}]) {
      const { release } = outside({ ticks: true, present: () => true, ...world })
      const { happened, failure } = yield* release
      assert.include(failure, "CI hasn't passed on main")
      assert.deepStrictEqual(happened.filter((what) => what.startsWith("GitHub")), [])
    }
  }))
