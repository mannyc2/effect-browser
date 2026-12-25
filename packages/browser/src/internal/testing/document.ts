/** Made-up documents, with our script in each, and what that is asked. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import type * as HappyDom from "happy-dom"
import type { World } from "../document/documentTypes.ts"
import { facts } from "../document/facts.ts"
import { keyboard } from "../document/keyboard.ts"
import { parts } from "../document/parts.ts"
import { type Pretend, pretend } from "../document/pretend.ts"
import * as Script from "../document/script.ts"
import { call } from "../page/source.ts"
import { trusted } from "../page/trusted.ts"

const pretending = "effectBrowserPretend"
/** Answers what a script in a page asks for. */
export type Fetching = (request: HappyDom.Request, window: HappyDom.BrowserWindow) => Promise<HappyDom.Response>

/** Opens documents, each with the scripts that there are by then. By itself, happy-dom would ask the network. */
export const opening = (Window: typeof HappyDom.Window, scripts: ReadonlyArray<string>, fetching: Fetching) => {
  const settings: HappyDom.IOptionalBrowserSettings = {
    // Where a link leads the tab goes itself.
    navigation: { disableMainFrameNavigation: true, disableChildPageNavigation: true, disableFallbackToSetURL: true },
    fetch: { interceptor: { beforeAsyncRequest: ({ request, window }) => fetching(request, window) } }
  }
  const pretended = call(pretend, pretending, Script.name, parts, facts, keyboard)
  return (url: string, html: string): HappyDom.Window => {
    const window = new Window({ url, settings })
    window.document.write(`${html}<style>[hidden]{display:none}</style>`)
    window.eval(Array.join([Script.source(""), pretended, ...scripts], ";\n"))
    return window
  }
}

/** What the document that shows can be asked, and the input that it can get. */
export interface Document {
  readonly ask: <K extends keyof World>(method: K, ...args: Parameters<World[K]>) => ReturnType<World[K]>
  readonly does: <K extends keyof Pretend>(
    method: K,
    ...args: Parameters<Pretend[K]>
  ) => Effect.Effect<ReturnType<Pretend[K]>>
}
export const make = (now: () => HappyDom.Window): Document => ({
  ask: <K extends keyof World>(method: K, ...args: Parameters<World[K]>) =>
    trusted<ReturnType<World[K]>>(now().eval(Script.ask(method, ...args))),
  does: <K extends keyof Pretend>(method: K, ...args: Parameters<Pretend[K]>) =>
    Effect.sync(() => {
      const given = Array.map(args, (arg) => Formatter.formatJson(arg))
      return trusted<ReturnType<Pretend[K]>>(now().eval(`${pretending}.${method}(${Array.join(given, ", ")})`))
    })
})
