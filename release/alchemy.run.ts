/**
 * A release, as an Alchemy stack. `bun run release` brings npm and GitHub to the versions in the package.json files:
 *
 *   1. npm trusts `release.yml` of this repository, run from main, to hand it new versions
 *   2. GitHub runs that workflow, which builds the packages and hands them over. Nobody can install them yet
 *   3. the owner confirms on npm's page, and npm publishes them
 *   4. GitHub gets a release, with its tag and what `notes.md` says of this version
 *
 * It runs on the owner's machine, where npm's page can open. Steps that are done are not done again, so a release that
 * stopped goes on from there, and with no new version there is nothing to do.
 */
import * as GitHub from "@alchemy.run/github"
import * as Actions from "@distilled.cloud/github/actions"
import * as Alchemy from "alchemy"
import * as Output from "alchemy/Output"
import * as RemovalPolicy from "alchemy/RemovalPolicy"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as ChildProcess from "effect/process/ChildProcess"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import browser from "../packages/browser/package.json" with { type: "json" }
import cdp from "../packages/cdp/package.json" with { type: "json" }
import chromium from "../packages/chromium/package.json" with { type: "json" }
import diagram from "../packages/diagram/package.json" with { type: "json" }
import strokes from "../packages/human-strokes/package.json" with { type: "json" }
import * as Npm from "./npm.ts"

const owner = "mannyc2"
const repo = "effect-browser"
const workflow = "release.yml"
/** In the order they go out, as the later ones need the ones before them. */
export const packages = Array.map(
  [cdp, browser, chromium, strokes, diagram],
  ({ name, version }) => ({ name, version })
)
const tag = `v${browser.version}`

class NotReleased extends Schema.TaggedError<NotReleased, { readonly NotReleased: unique symbol }>()("NotReleased", {
  message: Schema.String
}) {}

interface Versions {
  readonly packages: typeof packages
}

/** Has GitHub build main and hand the packages to npm, once CI has passed. Gives the commit they were built from. */
const Stage = Alchemy.Action(
  "Stage",
  Effect.fn("Stage")(function*(_: Versions & { readonly trusted: ReadonlyArray<string> }) {
    const spawner = yield* ChildProcessSpawner
    const commit = (yield* spawner.string(ChildProcess.make("git", ["rev-parse", "HEAD"]))).trim()
    const newest = (workflow_id: string, which: { readonly status?: "success" } = {}) =>
      Effect.map(
        Actions.listWorkflowRuns({ owner, repo, workflow_id, branch: "main", head_sha: commit, ...which }),
        ({ workflow_runs }) => workflow_runs[0]?.id
      )
    const ended = (run_id: number) =>
      Actions.getWorkflowRun({ owner, repo, run_id }).pipe(
        Effect.repeat({ while: ({ status }) => status !== "completed", schedule: Schedule.spaced("3 seconds") })
      )
    const ci = yield* newest("ci.yml")
    if (ci === undefined || (yield* ended(ci)).conclusion !== "success") {
      return yield* new NotReleased({ message: `CI hasn't passed on main for ${commit}, the commit checked out here.` })
    }
    const run_id = (yield* newest(workflow, { status: "success" })) ?? (yield* Actions.createWorkflowDispatch({
      owner,
      repo,
      workflow_id: workflow,
      ref: "main",
      return_run_details: true
    })).workflow_run_id
    const run = yield* ended(run_id)
    if (run.conclusion !== "success") return yield* new NotReleased({ message: `The build failed: ${run.html_url}` })
    if (run.head_sha !== commit) {
      return yield* new NotReleased({ message: `main has moved on from ${commit}. Pull it.` })
    }
    return { commit }
  })
)

/** Publishes what npm was handed, which is when npm asks the owner. */
const Publish = Alchemy.Action(
  "Publish",
  Effect.fn("Publish")(function*({ commit, packages }: Versions & { readonly commit: string }) {
    yield* Effect.forEach(packages, ({ name, version }) => Npm.publish(name, version), {
      concurrency: 1,
      discard: true
    })
    return { commit }
  })
)

export const providers = Layer.mergeAll(
  GitHub.providers(),
  Layer.provideMerge(Npm.trustedPublisherProvider, Npm.signedIn)
)

export const program = Effect.gen(function*() {
  const environment = yield* GitHub.Environment("npm", {
    owner,
    repository: repo,
    name: "npm",
    deploymentBranchPolicy: { customBranchPolicies: ["main"] }
  })
  const trusted = yield* Effect.forEach(packages, ({ name }) =>
    Npm.TrustedPublisher(name, {
      package: name,
      repository: `${owner}/${repo}`,
      workflow,
      environment: environment.name
    }), { concurrency: 1 })
  const staged = yield* Stage({ packages, trusted: Output.all(...Array.map(trusted, ({ id }) => id)) })
  const published = yield* Publish({ packages, commit: staged.commit })
  const fs = yield* FileSystem.FileSystem
  const release = yield* GitHub.Release("release", {
    owner,
    repository: repo,
    tagName: tag,
    targetCommitish: published.commit,
    prerelease: tag.includes("-"),
    body: yield* Effect.orDie(fs.readFileString(new URL("notes.md", import.meta.url).pathname))
  }).pipe(RemovalPolicy.retain())
  return { release: release.htmlUrl }
})

export default Alchemy.Stack("effect-browser", { providers, state: Alchemy.localState() }, program)
