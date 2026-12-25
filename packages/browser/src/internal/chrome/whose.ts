/** Which requests are the program's, in a Chrome where a person or another program has tabs as well. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Network from "@effect-browser/cdp/Network"
import * as Page from "@effect-browser/cdp/Page"
import * as Target from "@effect-browser/cdp/Target"
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"

/** What has been in a tab of the program so far: its frames, and the sites of their pages. */
interface Followed {
  readonly frames: Set<string>
  readonly sites: Set<string>
}
const siteOf = (url: string) => Option.map(Result.getSuccess(Url.fromString(url)), ({ origin }) => origin)

/** Follows the frames of the session at hand. Chrome tells of a page or a frame before it holds back what that asks for. */
const follow = Effect.fnUntraced(function*({ frames, sites }: Followed) {
  yield* Cdp.listen(Page.frameAttached, ({ frameId }) => Effect.sync(() => frames.add(frameId)))
  yield* Cdp.listen(Network.requestWillBeSent, ({ frameId, request, type }) =>
    Effect.sync(() => {
      if (frameId !== undefined) frames.add(frameId)
      // A site's service worker may be the one who fetches this page, and all that is in it.
      if (type === "Document") Option.map(siteOf(request.url), (site) => sites.add(site))
    }))
  yield* Cdp.tell(Page.enable())
  yield* Cdp.tell(Network.enable())
})

export const make = /*#__PURE__*/ Effect.sync(() => {
  const own = new Set<Followed>()
  const isIn = (is: (followed: Followed) => boolean) => Array.some(Array.fromIterable(own), is)
  /** The sites of workers that serve all tabs of their site. Anything else that isn't the program's has none. */
  const others = new Map<string, Option.Option<string>>()
  const lookUp = Effect.fnUntraced(function*(id: string) {
    const { targetInfos } = yield* Target.getTargets()
    const worker = Array.findFirst(
      targetInfos,
      ({ targetId, type }) => targetId === id && String.endsWith(type, "_worker")
    )
    const site = Option.flatMap(worker, ({ url }) => siteOf(url))
    others.set(id, site)
    return site
  })
  return {
    /** Counts the tab whose session is at hand as the program's, as long as that lasts. */
    claim: Effect.fnUntraced(function*(tab: string) {
      const followed: Followed = { frames: new Set([tab]), sites: new Set() }
      yield* Effect.acquireRelease(Effect.sync(() => own.add(followed)), () => Effect.sync(() => own.delete(followed)))
      yield* follow(followed)
      yield* Cdp.forEachTarget(() => follow(followed), { types: ["iframe"] }).pipe(Effect.forkScoped)
    }),
    /** Whether a tab of the program asks for something, or a worker of a site that one of them has been at. It asks the browser. */
    isOwn: Effect.fnUntraced(function*({ frameId }: Protocol.Fetch.RequestPausedEvent) {
      if (isIn(({ frames }) => frames.has(frameId))) return true
      const site = others.get(frameId) ?? (yield* lookUp(frameId))
      return Option.exists(site, (site) => isIn(({ sites }) => sites.has(site)))
    })
  }
})
