/** Whose requests a program's rules are for, in a made-up Chrome that somebody else uses as well. */
import { Fetch, Network, Page, type Protocol, Runtime, Target, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import * as Chrome from "../src/internal/chrome/chrome.ts"
import { block } from "../src/internal/page/requests.ts"
import { trusted } from "../src/internal/page/trusted.ts"

const quiet = Effect.repeat(Effect.yieldNow, { times: 100 })
const target = (targetId: string, type: string, url = ""): Protocol.Target.TargetInfo => ({
  targetId,
  type,
  url,
  title: "",
  attached: false,
  canAccessOpener: false
})
const appears = (info: Protocol.Target.TargetInfo, on?: string) =>
  TestCdp.emit(
    Target.attachedToTarget,
    { sessionId: `on ${info.targetId}`, waitingForDebugger: false, targetInfo: info },
    on
  )
const workers = [
  target("worker of both", "service_worker", "https://own.example/sw.js"),
  target("worker of others", "shared_worker", "https://else.example/shared.js")
]
const chrome = TestCdp.layer([
  TestCdp.reply(Target.getTargets, () => Effect.succeed({ targetInfos: [target("before", "page"), ...workers] })),
  TestCdp.reply(Target.createTarget, () => Effect.as(appears(target("own", "page")), { targetId: "own" })),
  TestCdp.reply(
    Target.closeTarget,
    () =>
      Effect.as(TestCdp.emit(Target.detachedFromTarget, { sessionId: "on own", targetId: "own" }), { success: true })
  ),
  TestCdp.reply(Page.addScriptToEvaluateOnNewDocument, () => Effect.succeed({ identifier: "1" })),
  TestCdp.reply(Runtime.evaluate, () => Effect.never)
])
const request = (url: string) =>
  trusted<Protocol.Network.Request>({ url, method: "GET", headers: {}, initialPriority: "High" })
/** A frame in a page asks for its document, as Chrome tells it on the session of the page. */
const asks = (frameId: string, url: string, on: string) =>
  TestCdp.emit(
    Network.requestWillBeSent,
    trusted<Protocol.Network.RequestWillBeSentEvent>({
      requestId: url,
      request: request(url),
      type: "Document",
      frameId
    }),
    on
  )
/** Which of these had to do without what they asked for, as a rule blocks everything. */
const blocked = Effect.fnUntraced(function*(...frames: ReadonlyArray<string>) {
  yield* Effect.forEach(frames, (frameId) =>
    TestCdp.emit(Fetch.requestPaused, {
      requestId: `by ${frameId}`,
      request: request("https://own.example/data"),
      frameId,
      resourceType: "XHR"
    }), { concurrency: 1 })
  yield* quiet
  return Array.flatMap(yield* TestCdp.sent, ({ method, params }) => {
    const { requestId } = trusted<{ readonly requestId: string }>(params)
    return method === "Fetch.failRequest" ? [String.replace(requestId, "by ", "")] : []
  })
})

it.effect("rules in a Chrome that somebody else uses are for the program's tabs, and workers of the sites there", () =>
  Effect.gen(function*() {
    const browser = yield* Chrome.join
    yield* browser.onRequest("*", () => Effect.succeed(block))
    yield* browser.newPage
    yield* appears(target("theirs", "page"))
    yield* asks("own", "https://own.example/", "on own")
    yield* asks("frame", "https://frame.example/", "on own")
    yield* TestCdp.emit(Page.frameAttached, { frameId: "blank", parentFrameId: "own" }, "on own")
    yield* appears(target("frame", "iframe"), "on own")
    yield* quiet
    yield* asks("frame in it", "https://deep.example/", "on frame")
    yield* asks("frame of theirs", "https://else.example/", "on theirs")
    yield* appears({ ...target("popup", "page"), openerId: "own" })
    yield* quiet
    const own = ["own", "frame", "blank", "frame in it", "popup", "worker of both"]
    assert.deepStrictEqual(yield* blocked(...own, "theirs", "frame of theirs", "worker of others"), own)
  }).pipe(Effect.scoped, Effect.provide(chrome)))
