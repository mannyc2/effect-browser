/** The page and the browser as services, and the data they give, apart from what works on them. */
import type { Protocol } from "devtools-protocol"
import type { ProtocolMapping } from "devtools-protocol/types/protocol-mapping.js"
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as HttpServerRequest from "effect/http/HttpServerRequest"
import type * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type { BrowserLost, PageError } from "../../PageError.ts"
import { Act, type Request } from "./actTypes.ts"
import { Address, Given, Words } from "./addresses.ts"
import type { Change } from "./changeTypes.ts"
import { Box, type Outline, Point, type Ref } from "./outlineTypes.ts"

/** Names a tab for as long as its browser runs, so a program that connects again finds it with `Page.layerId`. */
export const Id = /*#__PURE__*/ Schema.String.pipe(/*#__PURE__*/ Schema.brand("effect-browser/Page/Id"))
export type Id = typeof Id.Type

/** A picture of the page, or of the part of it in `box`. As it stands it goes into a file, a `Prompt` or a `Decision`. */
export class Screenshot
  extends Schema.Class<Screenshot, { readonly brand: unique symbol }>("effect-browser/Page/Screenshot")({
    mediaType: Schema.Literal("image/jpeg"),
    /** The bytes of the JPEG. */
    data: Schema.Uint8Array,
    box: Box,
    /** When the page showed it. */
    shownAt: Schema.DateTimeUtc
  })
{}

const on = { at: Schema.DateTimeUtc, page: Id }

/** Something that happened on a page. `at` is on the clock that also stamps screenshots and changes, and never goes back. */
export const PageEvent = /*#__PURE__*/ Schema.TaggedUnion({
  /** The address changed: a new document, or the same one with `pushState` or a fragment. */
  Navigated: { ...on, url: Address, sameDocument: Schema.Boolean },
  Loaded: on,
  /** This page opened a tab, to go on in with `Page.layerId`. */
  OpenedTab: { ...on, tab: Id },
  Closed: { ...on, because: /*#__PURE__*/ Schema.Literals(["closed", "crashed"]) },
  /** `answer` is "true", "false", or the text that a prompt got. */
  DialogAnswered: { ...on, kind: Schema.String, message: Schema.String, answer: Given },
  Requested: { ...on, request: Schema.String, method: Schema.String, url: Address, kind: Schema.String },
  Responded: { ...on, request: Schema.String, status: Schema.Int },
  RequestFailed: { ...on, request: Schema.String, why: Schema.String },
  /** An act ended. `error` says why it failed; `reachedPage` is as in `PageError`. */
  Acted: {
    ...on,
    act: Act,
    startedAt: Schema.DateTimeUtc,
    reachedPage: Schema.Boolean,
    error: /*#__PURE__*/ Schema.optional(Schema.String)
  },
  PointerMoved: { ...on, to: Point },
  /** The page's own script threw, or logged an error. */
  ScriptFailed: { ...on, message: Words }
})
export type PageEvent = typeof PageEvent.Type

export type Commands = ProtocolMapping.Commands
export type Events = ProtocolMapping.Events
/** Sends a command of Chrome's protocol, and gives Chrome's answer, both in its own types. */
export type Send<E, R = never> = <M extends keyof Commands>(
  method: M,
  ...params: Commands[M]["paramsType"]
) => Effect.Effect<Commands[M]["returnType"], E, R>
/** Follows an event of Chrome's protocol, in its own type. */
export type Follow<E, R = never> = <K extends keyof Events>(event: K) => Stream.Stream<Events[K][0], E, R>

/**
 * One tab, in the few parts that everything else here is made of. A program uses the functions of `Page`. To change a part
 * for all of them, in this tab, give the program `Effect.updateService(Page.Page, (page) => ({ ...page, … }))`.
 */
export interface Tab {
  readonly id: Id
  /** The tab that opened this one. */
  readonly opener: Id | undefined
  readonly perform: (act: Request) => Effect.Effect<void, PageError>
  /** Runs an effect while every act but its own waits, in the whole browser. The acts under way are over before it begins. */
  readonly hold: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  /** What the page shows: at once, and again whenever that changes. `outline`, `text`, `find` and `waitFor` all read this. */
  readonly outlines: Stream.Stream<Outline, PageError>
  /** These two end once the page is quiet. A made-up page always is, so a test needn't let time pass. */
  readonly settled: Effect.Effect<void, PageError>
  readonly still: Effect.Effect<void, PageError>
  readonly evaluate: (expression: string) => Effect.Effect<unknown, PageError>
  /**
   * The window, or what shows in it of an element or a box. An element is brought into view first. `scale` is how many pixels
   * of the picture a CSS pixel gets: 1, or less for a small one.
   */
  readonly screenshot: (part: Ref | Box | undefined, scale: number) => Effect.Effect<Screenshot, PageError>
  readonly screencast: Stream.Stream<Screenshot, PageError>
  readonly changes: Stream.Stream<Change, PageError>
  readonly events: Stream.Stream<PageEvent>
  readonly close: Effect.Effect<void, PageError>
  /** Runs a script in every document from now on, before the document's own. */
  readonly addInitScript: (source: string) => Effect.Effect<void, PageError>
  readonly send: Send<PageError>
  readonly on: Follow<PageError>
}

/** The page at hand, which every function of `Page` works on. */
export class Page extends /*#__PURE__*/ Context.Service<Page, Tab>()("effect-browser/Page/Page") {}

/**
 * Which requests: by the whole address, where `*` stands for any text, or in Chrome's own terms, such as
 * `{ resourceType: "Image" }`. A path alone, as `"/api/*"`, is one at any site. An address with a `*` is written as
 * `new URL(…).href` has it, without a `#` and what follows: `https://a.example/caf%C3%A9*`.
 */
export type RequestPattern = string | Pick<Protocol.Fetch.RequestPattern, "urlPattern" | "resourceType">

/** A box the page put up with `alert`, `confirm` or `prompt`, or before it is left. The page waits for the answer. */
export interface Dialog {
  readonly kind: "alert" | "confirm" | "prompt" | "beforeunload"
  readonly message: string
  readonly page: Id
}

/** One running browser, in the few parts that the functions of `Browser` are made of. */
export class Browser extends /*#__PURE__*/ Context.Service<Browser, {
  readonly pages: Effect.Effect<ReadonlyArray<Tab>>
  readonly newPage: Effect.Effect<Tab, PageError, Scope.Scope>
  readonly opened: Stream.Stream<Tab>
  readonly lost: Effect.Effect<BrowserLost>
  /** For as long as the scope is open, each tab waits for this before its first script. */
  readonly onPage: (
    setup: (tab: Tab) => Effect.Effect<void, never, Scope.Scope>
  ) => Effect.Effect<void, never, Scope.Scope>
  /**
   * The same for each request that matches, and what the page gets for it. The answer's own scope ends once it has it. It fails
   * where the browser can't hold those requests back.
   */
  readonly onRequest: (
    which: RequestPattern,
    answer: (
      request: HttpServerRequest.HttpServerRequest
    ) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, Scope.Scope>
  ) => Effect.Effect<void, PageError, Scope.Scope>
  readonly onDialog: (
    answer: (dialog: Dialog) => Effect.Effect<boolean | string>
  ) => Effect.Effect<void, never, Scope.Scope>
  readonly send: Send<PageError>
  readonly on: Follow<PageError>
}>()("effect-browser/Browser/Browser") {}
