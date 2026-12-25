# @effect-browser/cdp

Chrome's DevTools Protocol for [Effect](https://effect.website). Every command of the protocol is a typed function, every
event can be followed without a gap, and nothing waits for ever.

```ts
import { Cdp, Page, Runtime } from "@effect-browser/cdp"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, Layer, Queue } from "effect"
import { ChildProcess } from "effect/process"

const title = Effect.fnUntraced(function*(url: string) {
  const loads = yield* Cdp.subscribe(Page.loadEventFired) // from now on, so nothing is missed
  yield* Page.enable()
  yield* Page.navigate({ url })
  yield* Queue.take(loads)
  const { result } = yield* Runtime.evaluate({ expression: "document.title" })
  return result.value
}, Effect.scoped) // here `loads` ends, and Chrome gets `Page.disable`

const chrome = ChildProcess.make("google-chrome", ["--headless", "--user-data-dir=/tmp/my-profile"])
const tab = Cdp.layerTab.pipe(Layer.provide(Cdp.layerPipe(chrome)), Layer.provide(NodeServices.layer))

title("https://example.com").pipe(Effect.flatMap(Console.log), Effect.provide(tab), NodeRuntime.runMain)
```

It works with Chrome, Chromium, Edge and other browsers made from Chromium, with hosted browsers, and with Node programs. It is
for programs that need the protocol itself: tools for performance, network, memory and debugging, recorders, crawlers. It has
no functions to find or click a button. See [when to use something else](#when-to-use-something-else).

It needs `effect` 4.2, and runs wherever Effect has a `Socket`: Node, Bun, Deno, a browser, a worker:

```sh
npm install @effect-browser/cdp@alpha effect
```

**This is an early version.**

- [Connect](#connect)
- [Commands](#commands)
- [Sessions](#sessions)
- [Events](#events)
- [What Chrome waits for](#what-chrome-waits-for)
- [Every tab, frame and worker](#every-tab-frame-and-worker)
- [How things end](#how-things-end)
- [Tests without Chrome](#tests-without-chrome)
- [See what it does](#see-what-it-does)
- [Whole programs](#whole-programs)
- [Good to know about Chrome](#good-to-know-about-chrome)
- [When to use something else](#when-to-use-something-else)
- [Speed](#speed)

## Connect

Each of these layers gives a `Cdp.Session`, which commands run on.

| Layer                                        | Speaks to                                                                                                      | Needs                                |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `Cdp.layerPipe(command)`                     | a Chrome that it starts, over a pipe that no other program can reach                                           | `ChildProcessSpawner`                |
| `Cdp.layerHttp("http://localhost:9222")`     | a Chrome started with `--remote-debugging-port=9222`, or a program started with `node --inspect`, at port 9229 | `HttpClient`, `WebSocketConstructor` |
| `Cdp.layerWebSocket("wss://…", { headers })` | a hosted browser, or any address of a WebSocket                                                                | `WebSocketConstructor`               |
| `Cdp.layer`                                  | whatever is at the other end of a `Socket`                                                                     | `Socket`                             |

What they need comes from the platform. For Node:

```ts
import { Cdp } from "@effect-browser/cdp"
import { NodeServices, NodeWS } from "@effect/platform-node"
import { Config, Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { ChildProcess } from "effect/process"

const clients = Layer.merge(FetchHttpClient.layer, NodeWS.layerWebSocketConstructor)

export const started = Cdp.layerPipe(
  ChildProcess.make("google-chrome", ["--headless", "--no-first-run", "--user-data-dir=/tmp/my-profile"])
).pipe(Layer.provide(NodeServices.layer))

export const running = Cdp.layerHttp("http://localhost:9222").pipe(Layer.provide(clients))

export const hosted = Layer.unwrap(Effect.gen(function*() {
  const url = yield* Config.Redacted("BROWSER_URL") // an address with a key in it can stay secret
  const key = yield* Config.Redacted("BROWSER_KEY")
  return Cdp.layerWebSocket(url, { headers: { authorization: key } })
})).pipe(Layer.provide(clients))
```

`Cdp.layerPipe` adds what Chrome needs for the pipe to the command. Chrome ends once the pipe closes, so none is left behind
where the program is killed. `Cdp.socketPipe(command)` gives the `Socket` alone, with Chrome's process.

`NodeSocket` has a `WebSocketConstructor` too, Node's own. That one ends the connection at a compressed message that holds more
than 4 MB, such as a large screenshot from a remote Chrome. With Bun, take `BunServices`, `BunSocket` and `BunRuntime` from
`@effect/platform-bun`.

An address may have a path, a key, or a user and a password, as in `https://user:password@browsers.example/1?token=…`. The
WebSocket gets them too. Errors name only the host.

At the other end of these is the **browser**, not a page. For a new tab, which closes with the layer, put `Cdp.layerTab` on top:
`Cdp.layerTab.pipe(Layer.provide(started))`. With a Node program the session is the program's own, so there is no tab to open.
One started with `--inspect-brk` begins to run only after `Runtime.runIfWaitingForDebugger()`.

Chrome ignores `--remote-debugging-port` and the pipe unless `--user-data-dir` names a folder other than your usual profile.

## Commands

`Page.navigate`, `Runtime.evaluate`: each domain of the protocol is a module, and each command a function of its name. It takes
the parameters that Chrome describes, or none where all of them are optional, and gives Chrome's answer. What Chrome says about
it is on hover, as well as whether it is experimental or deprecated.

A command fails with one of two errors:

- `CommandRefused`: Chrome said no. `why` and `code` are Chrome's.
- `SessionEnded`: there is nobody to answer any more. `because` is `"closed"`, `"crashed"`, `"detached"` or `"lost"`. Where
  `unanswered` names the command, it was sent before that, and Chrome may have done it: a click on "Close" closes the tab and
  gets no answer. Without `unanswered` it was not done.

```ts
import { Page } from "@effect-browser/cdp"
import { Effect } from "effect"

export const visit = (url: string) =>
  Page.navigate({ url }).pipe(
    Effect.timeout("10 seconds"),
    Effect.catchTag("CommandRefused", ({ why }) => Effect.logWarning(`Chrome wouldn't: ${why}`))
  )
```

**What you switch on is switched off.** `Network.enable()`, `Debugger.enable()`, `Page.startScreencast()` and others that begin
something need a `Scope`. When it closes, Chrome is told to stop, unless another part of the program still has the same thing
on: they are counted, for each session. So use them where you need them, under `Effect.scoped`, and don't think of the others.

**What you set stays set** until you set it again or the session ends: the size of the window, a user agent, a slow network. To
have it undone sooner, `Cdp.tell` the command that clears it in a finalizer.

**A command that is newer than this package** needs its name and types, no more:

```ts
import { Cdp } from "@effect-browser/cdp"

export const levitate = Cdp.command<[{ readonly height: number }], { readonly reached: number }>("Page.levitate")
export const landed = Cdp.event<"Page.landed", { readonly softly: boolean }>("Page.landed")
```

What a newer Chrome sends that this package doesn't know is given to you as it came. The types are of
`devtools-protocol`, whose names are exported too: `import type { Protocol } from "@effect-browser/cdp"`.

## Sessions

Chrome speaks to each tab, frame and worker in a session of its own, and to the browser in one more. A command goes to the
session at hand, which is the service `Cdp.Session`. Commands of `Target` and `Browser` belong on the browser's session, most
others on a tab's.

- `Cdp.layerTab` opens a tab, and closes it with the layer.
- `Cdp.onTarget(targetId, effect)` runs an effect on a target whose id you have.
- `Cdp.attach(targetId)` gives its session as a value, for a program that speaks to several at once.

```ts
import { Cdp, Runtime, Target } from "@effect-browser/cdp"
import { Effect } from "effect"

const evaluate = (expression: string) => Effect.map(Runtime.evaluate({ expression }), ({ result }) => result.value)

/** On the browser's session. */
export const titles = Effect.gen(function*() {
  const { targetInfos } = yield* Target.getTargets()
  const pages = targetInfos.filter(({ type }) => type === "page")
  return yield* Effect.forEach(pages, ({ targetId }) => Cdp.onTarget(targetId, evaluate("document.title")), {
    concurrency: 5
  })
})

export const copyAddress = Effect.fnUntraced(function*(from: string, to: string) {
  const one = yield* Cdp.attach(from)
  const other = yield* Cdp.attach(to)
  const address = yield* evaluate("location.href").pipe(Effect.provideService(Cdp.Session, one))
  yield* evaluate(`location.href = ${JSON.stringify(address)}`).pipe(Effect.provideService(Cdp.Session, other))
}, Effect.scoped)
```

## Events

`Cdp.subscribe(event)` gives a queue of what the event tells, its parameters, from that moment on until the scope closes.

- **Subscribe before the command that causes the event.** Then nothing is missed. What Chrome sends before the answer to a
  command is in the queue when the command returns.
- **Most events come only once their domain is on**: `Page.enable()` for those of `Page`, and so on.
- Each subscriber has its own queue. A slow one holds up nobody, and loses nothing. For one that wants only the present, there
  is `Cdp.subscribe(event, { newest: 1 })`.
- The queue fails with `SessionEnded` when the session ends, after what came before that.

Any number of events in one queue keep the order that Chrome sent them in. Each comes with its `method`, which tells them apart:

```ts
import { Cdp, Network } from "@effect-browser/cdp"
import { Console, Effect, Stream } from "effect"

export const logRequests = Effect.gen(function*() {
  const events = yield* Cdp.subscribe(Cdp.anyOf(Network.requestWillBeSent, Network.loadingFailed))
  yield* Network.enable()
  yield* Stream.runForEach(Stream.fromQueue(events), (event) =>
    event.method === "Network.requestWillBeSent"
      ? Console.log(event.params.request.url)
      : Console.log(`failed: ${event.params.errorText}`))
}).pipe(Effect.scoped)
```

`Cdp.listen(event, handler)` runs an effect on the parameters of each event instead, begun in the moment that the event is
read. As long as the handler waits for nothing, it is done before the answer to any command that Chrome gave later. So a `Ref`
that it sets is up to date after each command.

`Cdp.during(event, command)` is a stream of the events that come while a command runs, such as the parts of a heap snapshot. It
ends with the command.

`Cdp.read(handle)` streams what Chrome gives only a handle for, such as a large PDF, as bytes.

## What Chrome waits for

Some events are questions, and the page stands still until they are answered. `Cdp.answer(event, handler)` runs the handler for
each. In it, answer with one of the commands:

| Event                                | Answered by                                                                                | If nobody answers                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `Fetch.requestPaused`                | `Fetch.continueRequest`, `continueResponse`, `fulfillRequest`, `failRequest`               | the request goes on                                 |
| `Fetch.authRequired`                 | `Fetch.continueWithAuth`                                                                   | no password is given                                |
| `Page.javascriptDialogOpening`       | `Page.handleJavaScriptDialog`                                                              | OK for an alert and for leaving a page, else Cancel |
| `Page.screencastFrame`               | `Page.screencastFrameAck`                                                                  | the next picture may come                           |
| `Debugger.paused`                    | `Debugger.resume`, `stepInto`, `stepOut`, `stepOver`, `continueToLocation`, `restartFrame` | the program goes on                                 |
| `FedCm.dialogShown`                  | `FedCm.selectAccount`, `clickDialogButton`, `dismissDialog`                                | it is dismissed                                     |
| `DeviceAccess.deviceRequestPrompted` | `DeviceAccess.selectPrompt`, `cancelPrompt`                                                | it is cancelled                                     |

```ts
import { Cdp, Fetch } from "@effect-browser/cdp"
import { Effect } from "effect"

export const withoutImages = <A, E, R>(program: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    yield* Cdp.answer(Fetch.requestPaused, ({ requestId, resourceType }) =>
      resourceType === "Image" ? Fetch.failRequest({ requestId, errorReason: "BlockedByClient" }) : Effect.void)
    yield* Fetch.enable({ patterns: [{ urlPattern: "*" }] })
    return yield* program
  }).pipe(Effect.scoped)
```

A request can also be held once its response is there. This one changes each page on its way that says it is HTML in UTF-8:

```ts
import { Cdp, Fetch } from "@effect-browser/cdp"
import { Effect } from "effect"
import { Base64 } from "effect/encoding"

export const rewriting = (change: (html: string) => string) =>
  Effect.gen(function*() {
    yield* Cdp.answer(Fetch.requestPaused, ({ requestId, responseHeaders = [], responseStatusCode }) =>
      Effect.gen(function*() {
        const type = responseHeaders.find(({ name }) =>
          /^content-type$/i.test(name)
        )?.value ?? ""
        if (responseStatusCode !== 200 || !/html.*utf-8/i.test(type)) return // it goes on as it is
        const { base64Encoded, body } = yield* Fetch.getResponseBody({ requestId })
        const html = base64Encoded ? yield* Effect.fromResult(Base64.decodeString(body)) : body
        // Chrome has unpacked the body, so what these two say is no longer so.
        const headers = responseHeaders.filter(({ name }) => !/^content-(encoding|length)$/i.test(name))
        const answer = { requestId, responseCode: 200, responseHeaders: headers, body: Base64.encode(change(html)) }
        yield* Fetch.fulfillRequest(answer)
      }))
    yield* Fetch.enable({ patterns: [{ resourceType: "Document", requestStage: "Response" }] })
  }) // it goes on until the scope around it closes
```

Every question gets exactly one answer. When the handler returns without one, fails or is interrupted, when Chrome refuses its
answer, or when nobody answers this kind at all, Chrome gets the one in the last column. A handler that fails is logged as a
warning. Each question has its own fiber, so a slow handler holds up no other.

Where several parts of a program answer the same kind, the last to come is asked first, and the next only if that one gives no
answer.

`Cdp.subscribe` doesn't take these events, as nobody would answer them. `Cdp.hold(event)` gives them in a queue, for a program
that goes through them one by one, such as a debugger. Only to look on, subscribe to `Cdp.anyOf(event)`.

```ts
import { Cdp, Debugger, Runtime } from "@effect-browser/cdp"
import { Console, Effect, Queue } from "effect"

/** On a program that was started with `node --inspect-brk`: prints what `total` holds at line 3, and lets the program go on. */
export const inspect = Effect.gen(function*() {
  const pauses = yield* Cdp.hold(Debugger.paused)
  yield* Debugger.enable()
  const { breakpointId } = yield* Debugger.setBreakpointByUrl({ urlRegex: "app\\.js$", lineNumber: 2 }) // counts from 0
  yield* Runtime.runIfWaitingForDebugger()
  yield* Queue.take(pauses) // `--inspect-brk` stops at the first line
  yield* Debugger.resume()
  const { callFrames: [frame], hitBreakpoints } = yield* Queue.take(pauses)
  if (frame !== undefined && hitBreakpoints?.includes(breakpointId) === true) {
    const callFrameId = frame.callFrameId
    const { result } = yield* Debugger.evaluateOnCallFrame({ callFrameId, expression: "total" })
    yield* Console.log(result.value)
  }
}).pipe(Effect.scoped) // here Chrome gets `Debugger.disable`, and the program runs on
```

## Every tab, frame and worker

`Cdp.forEachTarget(setup)` runs an effect on every target below the session at hand, now and later. On the browser's session
that is every tab, popup, frame of another site and worker. On a tab's it is the frames and workers in it, but not the tab: run
the effect there yourself too, as [har](examples/har.ts) does.

```ts
import { Cdp, Page, Runtime } from "@effect-browser/cdp"
import { Console, Effect } from "effect"

/** On the browser's session. */
export const watch = Cdp.forEachTarget((target) =>
  Effect.gen(function*() {
    if (target.type === "page") {
      yield* Page.enable()
      yield* Cdp.tell(Page.addScriptToEvaluateOnNewDocument({ source: "window.isWatched = true" }))
    }
    yield* Cdp.listen(Runtime.exceptionThrown, ({ exceptionDetails }) =>
      Console.log(`${target.url}: ${exceptionDetails.text}`))
    yield* Runtime.enable()
    yield* Effect.forkScoped(
      Effect.catchTag(Cdp.ended, "SessionEnded", ({ because }) =>
        Console.log(`${target.url}: ${because}`))
    )
  })
)
```

- **A new target waits before its first line** until the effect is done, and then goes on, also when the effect failed. So what
  goes on for long belongs in `Cdp.listen`, or in a fork.
- `target` is Chrome's description, with its `targetId`, `type` and `url` as they were when Chrome told of it. The address isn't
  kept up to date: subscribe to `Page.frameNavigated` for that.
- Each target has its own `Session` and its own `Scope`. The scope closes when the target does, or crashes, and its finalizers
  get the `SessionEnded` that says which. A crashed tab that is loaded again is a new target.
- **A target may end right after its last events.** `Cdp.listen` has run its handler on each by then. A fork that reads them from
  a queue has one more turn, and is interrupted where it waits for something else. What has to finish, such as a report of a
  crash, belongs in a scope outside: `const outside = yield* Effect.scope` before `forEachTarget`, and `Effect.forkIn(outside)`
  in it, as in [tabs](examples/tabs.ts). A `Cdp.subscribe` that it reads has to be in that scope too, and ends by itself.
- **To open a tab that this sets up**, create it with `about:blank`, ask it anything, such as
  `Runtime.evaluate({ expression: "0" })` under `Cdp.onTarget(targetId, …)`, and then have it go to the page. It answers once it
  is set up. One that goes sooner, or that is created with the address of the page, loads all the same, but Chrome sometimes
  leaves out its first `Page.frameNavigated`.
- When `forEachTarget` returns, the targets that were there already are set up.
- `{ types: ["page"] }` as a second argument is for tabs only. The others go on at once.
- A popup that its opener can't reach answers nothing until it goes on. Commands without an answer, such as `Network.enable`,
  aren't waited for there. A command that gives something lets it go. If you don't need the answer, `Cdp.tell` the command, as
  above.
- Not every target knows every command: a worker has no `Page`. Chrome refuses those, and the effect fails there.

## How things end

A session ends when its target closes or crashes, when somebody else takes it, or when the connection is lost. Then everything
that waits on it fails with `SessionEnded`: commands, queues, streams, and the sessions inside it. What is asked later fails at
once. `Cdp.ended` waits for just that, and fails with it too.

A command that is interrupted is forgotten. To say something in a finalizer, use `Cdp.tell(command)`, which doesn't wait: Chrome
gives no answers while a page is on its way. What was told still goes out before the connection closes, and a session that you
are done with goes only once Chrome has answered it, while your program goes on.

To go on with a new browser, provide the layer inside of what is tried again:

```ts
import { Cdp, Runtime } from "@effect-browser/cdp"
import { Effect, type Layer, Schedule } from "effect"

export const steady = (browser: Layer.Layer<Cdp.Session, Cdp.SessionEnded>) =>
  Runtime.evaluate({ expression: "1 + 1" }).pipe(
    Effect.provide(browser),
    Effect.retry({
      while: (error) => error._tag === "SessionEnded" && error.because === "lost",
      schedule: Schedule.exponential("100 millis"),
      times: 5
    })
  )
```

## Tests without Chrome

`TestCdp.layer` is a Chrome that answers by a script. It gives a `Cdp.Session` for the program and `TestCdp` for the test:
`yield* TestCdp.sent` is what the program sent, each with its `method` and `params`, `yield* TestCdp.emit(event, params)` has
Chrome tell something, and `yield* TestCdp.lose` cuts the connection. It works under the `TestClock`. It opens and closes tabs
without a script, `tab 1`, `tab 2` and so on. What a reply emits is told on the tab that asked; elsewhere, name the tab's session: `on tab 1`.

```ts
import { Cdp, Inspector, Page, Runtime, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import { Effect, Layer } from "effect"

const chrome = TestCdp.layer([
  // What is emitted here comes before the answer.
  TestCdp.reply(Page.navigate, () => Effect.as(TestCdp.emit(Page.loadEventFired, { timestamp: 1 }), { frameId: "1" })),
  TestCdp.reply(Runtime.evaluate, () => Effect.succeed({ result: { type: "string", value: "Hello" } }))
])

it.effect("asks for the title", () =>
  Effect.gen(function*() {
    yield* Page.navigate({ url: "https://a.example" })
    const { result } = yield* Runtime.evaluate({ expression: "document.title" })
    assert.strictEqual(result.value, "Hello")
    assert.strictEqual((yield* TestCdp.sent).length, 2)
  }).pipe(Effect.provide(chrome)))

it.effect("hears that the tab crashed", () =>
  Effect.gen(function*() {
    yield* TestCdp.emit(Inspector.targetCrashed, undefined, "on tab 1")
    const error = yield* Effect.flip(Page.navigate({ url: "https://a.example" }))
    assert.strictEqual(error.message, "The target crashed.")
  }).pipe(Effect.provide(Cdp.layerTab.pipe(Layer.provideMerge(chrome)))))
```

A command that isn't in the script gets an empty answer if Chrome's is empty too, as for `Page.enable`. Else it is refused.

To test against what a real Chrome said, record it once and play it back:

```ts
import { Cdp, TestCdp } from "@effect-browser/cdp"
import { NodeServices } from "@effect/platform-node"
import { Layer } from "effect"
import { ChildProcess } from "effect/process"

const chrome = Cdp.layerPipe(ChildProcess.make("google-chrome", ["--headless", "--user-data-dir=/tmp/my-profile"]))

export const recording = Cdp.layerTab.pipe(
  Layer.provide(chrome),
  Layer.provide(TestCdp.layerRecorder("title.recording.txt")),
  Layer.provide(NodeServices.layer)
)
export const playback = Cdp.layerTab.pipe(
  Layer.provide(TestCdp.layerPlayback("title.recording.txt")),
  Layer.provide(NodeServices.layer)
)
```

The program has to send what it sent then. A recording is a text file with every message in it, cookies and passwords too, so
look at it before you commit it.

## See what it does

Every command is a span with its method as the name, and with `cdp.method`, `cdp.session` and `cdp.target`. Give the program
any of Effect's tracers, and you see what it asked, of which tab, and how long Chrome took. Without a tracer a span costs under
a microsecond.

## Whole programs

They are in [`examples`](examples), and run against a real Chrome in this package's checks.

| Program                                                        | Shows                                           |
| -------------------------------------------------------------- | ----------------------------------------------- |
| [title](examples/title.ts), [its test](examples/title.test.ts) | a first program, and testing it without Chrome  |
| [har](examples/har.ts)                                         | every request, with those of frames and workers |
| [intercept](examples/intercept.ts)                             | blocking and answering requests                 |
| [screencast](examples/screencast.ts)                           | pictures at the pace of a slow reader           |
| [pdf](examples/pdf.ts)                                         | a large answer into a file, piece by piece      |
| [heap](examples/heap.ts)                                       | a heap snapshot, told in parts                  |
| [coverage](examples/coverage.ts)                               | which code a page uses, and a trace             |
| [breakpoint](examples/breakpoint.ts)                           | stopping a Node program, and reading a variable |
| [tabs](examples/tabs.ts)                                       | following every tab, through a crash            |
| [again](examples/again.ts)                                     | going on with a new browser                     |
| [hosted](examples/hosted.ts)                                   | a hosted browser, with a key                    |

## Good to know about Chrome

- Chrome tells the browser's session of popups, not the tab that opened them.
- Requests of a worker or of a frame from another site come on their own session. Use `Cdp.forEachTarget`.
- The main frame of a tab has the id of its target, and no `parentId`.
- Pictures and bodies come as base64. `Base64.decode` from `effect/encoding` makes bytes of it.
- In a page that has just begun to load, `Page.navigate` returns when Chrome has begun, not when the page is there. Wait for
  `Page.loadEventFired`. For a page that can't be loaded it succeeds too, with an `errorText` in what it gives.
- `Page.addScriptToEvaluateOnNewDocument` does nothing unless `Page` is on, though Chrome doesn't say so.
- `Target.setAutoAttach` with a `filter` and `waitForDebuggerOnStart` stops the workers that the filter leaves out, for ever.
  `Cdp.forEachTarget` with `types` doesn't.
- `Tracing.end` may take ten seconds while one of Chrome's processes is starting.
- "Not attached to an active page" comes in the moment between two pages. Chrome has done nothing then, so this package sends
  the command again.
- `Runtime.enable` first tells of the contexts and the console messages that are there already, but only the first time on a
  session. `Debugger.enable` tells of every script that is there.
- A redirect is one more `Network.requestWillBeSent` with the same `requestId`, and `redirectResponse` in it.
- Headless Chrome on some Linux systems needs a sandbox helper: if it ends at once with "No usable sandbox", see
  [Chrome's own words on it](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md).

## When to use something else

- **To click, type, wait and find things as a person would**, use
  [`effect-browser`](https://github.com/mannyc2/effect-browser), which is made with this package, or Playwright or Puppeteer.
  The protocol has only raw input events, and it takes a lot to make those reliable.
- **For Firefox or Safari**, use Playwright, or WebDriver BiDi. This package speaks only Chrome's protocol.
- **Without Effect**, use `chrome-remote-interface`, or Puppeteer's `CDPSession`. This package is for programs made of effects.
- **For a protocol other than the pinned one**: the types here are of one version, and `chrome-remote-interface` can load those
  of the Chrome it speaks to.
- **Where each microsecond counts**, take the fastest of those below.

## Speed

Against a server that answers at once, in place of Chrome, whose own time would hide the difference. `bun bench/compare.ts 15`
makes these tables, of the best of 15 rounds, here on a computer that was busy with other things:

| On Node                      | @effect-browser/cdp | chrome-remote-interface | puppeteer-core | against the faster |
| ---------------------------- | ------------------: | ----------------------: | -------------: | -----------------: |
| a command after another (µs) |                  79 |                      61 |             76 |               +29% |
| 100 commands at once (ms)    |                1.90 |                    2.02 |           2.62 |                -6% |
| 100,000 events (ms)          |                 269 |                     194 |            322 |               +39% |
| an answer of 10 MB (ms)      |                  49 |                      39 |             35 |               +39% |

| On Bun                       | @effect-browser/cdp | chrome-remote-interface | puppeteer-core | against the faster |
| ---------------------------- | ------------------: | ----------------------: | -------------: | -----------------: |
| a command after another (µs) |                  42 |                      34 |             28 |               +48% |
| 100 commands at once (ms)    |                1.73 |                    1.66 |           0.95 |               +82% |
| 100,000 events (ms)          |                 217 |                     279 |            133 |               +63% |
| an answer of 10 MB (ms)      |                  28 |                      34 |             21 |               +32% |

So a command costs 14 to 18 µs more than with the fastest library, for its fiber and its span: it can be interrupted, traced and
retried like any effect. Chrome itself takes a hundred or more. An event costs less than a microsecond more, and most of that goes
into counting its bytes, by which Effect's `Socket` stops reading when a program doesn't keep up. The same count makes the
difference for 10 MB.
