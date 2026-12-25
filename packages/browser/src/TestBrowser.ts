/** A browser for tests, with no Chrome and no network. Its pages live in `happy-dom`, which has to be installed. */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { identity } from "effect/Function"
import * as Layer from "effect/Layer"
import * as PubSub from "effect/PubSub"
import * as Record from "effect/Record"
import * as Stream from "effect/Stream"
import { normal } from "./internal/page/addresses.ts"
import { couldnt } from "./internal/page/couldnt.ts"
import { during } from "./internal/page/during.ts"
import { Browser, Page, type Tab } from "./internal/page/pageTypes.ts"
import * as Requests from "./internal/page/requests.ts"
import { makeGate } from "./internal/page/turns.ts"
import * as Tabs from "./internal/testing/tab.ts"
import { Patience } from "./Page.ts"

/** What a test can ask of its browser. */
export class TestBrowser extends /*#__PURE__*/ Context.Service<TestBrowser, {
  readonly acts: Effect.Effect<ReadonlyArray<string>>
}>()("effect-browser/TestBrowser/TestBrowser") {}

/** Everything done so far, in the words of `Act.format`. */
export const acts: Effect.Effect<ReadonlyArray<string>, never, TestBrowser> = /*#__PURE__*/ Effect.flatMap(
  TestBrowser,
  ({ acts }) => acts
)

/**
 * A browser whose web is the HTML given for each address. Give that without a query: it is found with any, and
 * `Browser.onRequest` can tell them apart. Links and forms lead where they point, a form also by Enter, fields hold what is
 * typed, and `Page.evaluate` runs, but not the pages' own scripts. An address that isn't given can't be loaded, or fetched
 * by what `Page.evaluate` runs, unless `Browser.onRequest` answers it. Nothing is drawn: pictures are blank,
 * and only `hidden` and styles in the page hide.
 *
 * What isn't there fails at once, as `Page.Patience` is 0. `Page.waitFor` has no such end: it says in the log what it
 * waits for, and goes on.
 *
 * Forms and keys do what they do in Chrome, but for what needs a layout, a clipboard or a menu. A click in a text puts the
 * cursor at its end. An act fails with `CommandFailed`, and says what a test browser can't do, where Chrome would copy, paste
 * or undo, move through a text by its words or lines, choose in a list or a date by keys, select a word of several by two
 * clicks, or send files.
 */
export const layer = (site: Readonly<Record<string, string>>): Layer.Layer<Browser | Page | TestBrowser> =>
  Layer.effectContext(Effect.gen(function*() {
    // Bundlers look for it even where a program has no tests. With this `catch`, esbuild goes on without it.
    const { Window } = yield* Effect.promise(() => import("happy-dom").catch((cause) => Promise.reject(cause)))
    const rules = Requests.make(() => Effect.void, identity)
    const tabs = new Set<Tab>()
    const setups = new Set<Parameters<Browser["Service"]["onPage"]>[0]>()
    const opened = yield* PubSub.unbounded<Tab>()
    const done: Array<string> = []
    const shared: Tabs.Shared = {
      Window,
      site: new Map(Array.map(Record.toEntries(site), ([url, html]) => [normal(url), html])),
      rules,
      gate: yield* makeGate,
      scope: yield* Effect.scope,
      setups,
      tabs,
      opened,
      done,
      last: { tab: 0, ref: 0 }
    }
    const open = Effect.map(Tabs.make(shared), ({ page }) => page)
    const browser = Browser.of({
      pages: Effect.sync(() => Array.fromIterable(tabs)),
      newPage: Effect.acquireRelease(open, ({ close }) => Effect.ignore(close)),
      opened: Stream.fromPubSub(opened),
      lost: Effect.never,
      onPage: Effect.fnUntraced(function*(setup) {
        yield* during(setups, setup)
        yield* Effect.forEach(Array.fromIterable(tabs), setup, { concurrency: 1, discard: true })
      }),
      onRequest: rules.add,
      onDialog: () => Effect.void,
      send: (method, ..._) => Effect.mapError(Tabs.cannot(method), couldnt(`send ${method} to the browser`)),
      on: () => Stream.never
    })
    return Context.make(Browser, browser).pipe(
      Context.add(Page, yield* open),
      Context.add(Patience, 0),
      Context.add(TestBrowser, { acts: Effect.sync(() => [...done]) })
    )
  }))
