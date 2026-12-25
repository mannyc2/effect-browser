/**
 * npm, as far as a release needs it. npm changes nothing for us until its owner has said so on a page of npm's own, so
 * that page opens in the browser, once to sign in and once more to confirm. There is no key to keep: what npm hands out
 * after a page lives as long as the run.
 */
import { Credentials, DEFAULT_REGISTRY_URL } from "@distilled.cloud/npm"
import * as Staged from "@distilled.cloud/npm/stage"
import * as Trust from "@distilled.cloud/npm/trust"
import * as Interaction from "alchemy/Interaction"
import * as Provider from "alchemy/Provider"
import { Resource } from "alchemy/Resource"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Redacted from "effect/Redacted"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"

declare module "@distilled.cloud/npm/Credentials" {
  // Lets a stack's program ask for them.
  interface Credentials {
    readonly kind: "Credentials"
  }
}

export class NpmRefused extends Schema.TaggedError<NpmRefused, { readonly NpmRefused: unique symbol }>()("NpmRefused", {
  message: Schema.String
}) {}

const often = Schedule.spaced("3 seconds")

/**
 * Says which of its commands a request stands for, as npm's own client does. Only then does npm give a page to confirm on,
 * and not ask for a code from an app. Distilled sends a code each time, and an empty one is none.
 */
const asCommand = (command: "login" | "stage" | "trust") =>
  HttpClient.mapRequest((request) =>
    HttpClientRequest.setHeaders(
      request.headers["npm-otp"] === "" ? HttpClientRequest.removeHeader(request, "npm-otp") : request,
      { "npm-auth-type": "web", "npm-command": command }
    )
  )

const Token = Schema.Struct({ token: Schema.RedactedFromValue(Schema.String) })

/** Opens a page of npm's, and waits for what npm hands out once the owner is done there. */
const onPage = Effect.fnUntraced(function*(url: string, doneUrl: string) {
  const client = yield* HttpClient.HttpClient
  const expired = () => new NpmRefused({ message: "Nobody used npm's page in the five minutes it waits. Start again." })
  const waitFor = client.get(doneUrl).pipe(
    Effect.repeat({ while: (answer) => answer.status === 202, schedule: often }),
    Effect.filterOrFail((answer) => answer.status === 200, expired),
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Token))
  )
  const { token } = yield* Interaction.browserLogin({ provider: "npm", url, waitFor })
  return token
})

const Login = Schema.Struct({ loginUrl: Schema.String, doneUrl: Schema.String })

const signIn = Effect.gen(function*() {
  const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
  const { loginUrl, doneUrl } = yield* client.post(`${DEFAULT_REGISTRY_URL}/-/v1/login`).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Login))
  )
  return { registryUrl: DEFAULT_REGISTRY_URL, token: yield* onPage(loginUrl, doneUrl) }
}).pipe(Effect.updateService(HttpClient.HttpClient, asCommand("login")))

/** The owner's sign-in. Its page opens when something first needs it, and not again in this run. */
export const signedIn = Layer.effect(
  Credentials,
  Effect.flatMap(
    Effect.context<HttpClient.HttpClient | Interaction.Interaction | ChildProcessSpawner>(),
    (services) => Effect.cached(Effect.orDie(Effect.provideContext(signIn, services)))
  )
)

const Challenge = Schema.decodeUnknownOption(
  Schema.Struct({ body: Schema.Struct({ authUrl: Schema.String, doneUrl: Schema.String }) })
)

const onePageAtATime = Semaphore.withPermit(Semaphore.makeUnsafe(1))

/**
 * Asks npm for what its owner has to confirm. Each thing has a page of its own, as npm takes what it hands out after one
 * only once. Where a page has a box that skips the next ones for five minutes, ticking it does that.
 */
const confirmed = <A, E, R>(command: "stage" | "trust", ask: (npmOtp: Redacted.Redacted) => Effect.Effect<A, E, R>) =>
  ask(Redacted.make("")).pipe(
    Effect.catch((refused) =>
      Option.match(Challenge(refused), {
        onNone: () => Effect.fail(refused),
        onSome: ({ body }) => Effect.flatMap(onPage(body.authUrl, body.doneUrl), ask)
      })
    ),
    Effect.updateService(HttpClient.HttpClient, asCommand(command)),
    onePageAtATime
  )

/** A GitHub workflow that may hand npm new versions of a package without a key, for the owner to publish. */
export interface TrustedPublisher extends
  Resource<"Npm.TrustedPublisher", {
    readonly package: string
    readonly repository: string
    readonly workflow: string
    readonly environment: string
  }, { readonly id: string }>
{}

export const TrustedPublisher = Resource<TrustedPublisher>("Npm.TrustedPublisher")

export const trustedPublisherProvider = Provider.succeed(TrustedPublisher, {
  stables: ["id"],
  // npm can add one and take one away, and not change one.
  diff: ({ news, olds }) => Effect.succeed(Equal.equals(news, olds) ? undefined : { action: "replace" as const }),
  reconcile: Effect.fnUntraced(function*({ news }) {
    const { package: name, repository, workflow, environment } = news
    const added = yield* confirmed("trust", (npmOtp) =>
      Trust.configureTrustedPublisher({
        package: name,
        npmOtp,
        body: [{
          type: "github",
          claims: { repository, workflow_ref: { file: workflow }, environment },
          permissions: ["createStagedPackage"]
        }]
      })).pipe(
        // Somebody added it before, and this folder knows nothing of it.
        Effect.catchTag(
          "Conflict",
          () => confirmed("trust", (npmOtp) => Trust.getTrustedPublishers({ package: name, npmOtp }))
        )
      )
    // npm gives the list, or just the one that it added.
    const ours = Array.ensure(added).find(({ claims, type }) =>
      type === "github" && claims.repository === repository && claims.environment === environment
    )
    return ours ?? (yield* new NpmRefused({ message: `npm lists no trusted publisher of ${repository} for ${name}.` }))
  }),
  delete: ({ olds, output }) =>
    confirmed(
      "trust",
      (npmOtp) => Trust.deleteTrustedPublisher({ package: olds.package, config_uuid: output.id, npmOtp })
    ).pipe(
      Effect.catchTag("NotFound", () => Effect.void)
    )
})

const isPublished = Effect.fnUntraced(function*(name: string, version: string) {
  const answer = yield* HttpClient.get(`${DEFAULT_REGISTRY_URL}/${encodeURIComponent(name)}/${version}`)
  return answer.status === 200
})

/** Publishes a version that GitHub handed to npm, once npm is done looking at it. One that is out already is fine. */
export const publish = Effect.fn("publish")(function*(name: string, version: string) {
  if (yield* isPublished(name, version)) return
  const stage_id = yield* Staged.getStageItems({ package: name }).pipe(
    Effect.map(({ items = [] }) => items.find((item) => item.version === version && item.status !== "validating")?.id),
    Effect.repeat({ while: (id) => id === undefined, schedule: often }),
    Effect.flatMap(Effect.fromNullishOr)
  )
  yield* confirmed("stage", (npmOtp) => Staged.approveStagePackageVersion({ stage_id, npmOtp }))
  yield* isPublished(name, version).pipe(Effect.repeat({ until: (published) => published, schedule: often }))
}, Effect.timeout("30 minutes"))
