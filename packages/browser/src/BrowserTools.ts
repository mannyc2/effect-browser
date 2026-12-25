/**
 * The browser as tools for a model, for `effect/ai`'s own loop, another one, or an MCP client. After each act the model
 * reads what the act changed, so it needn't look at the whole page again. Calls made together run one after the other. Once one
 * has failed, the acts among those that came by then aren't done, as the model asked for them without knowing. A failure goes
 * back to the model in words.
 *
 * A page's own text reaches the model as it is, so it may look like a control or like something that a tool says. Where
 * strangers write on a page, guard what the model does: a guard is told of the element itself.
 */
import type * as Tool from "effect/ai/Tool"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { type Browser, Page } from "./internal/page/pageTypes.ts"
import * as Handlers from "./internal/tools/handlers.ts"
import { toolkit, type Tools } from "./internal/tools/toolkit.ts"

export * from "./internal/tools/toolkit.ts"

/**
 * Makes the tools work on this browser, starting on the page at hand. Within it, the page at hand is whichever tab the
 * model is on, so tools of your own, captions and live pictures follow the model.
 */
export const layer: Layer.Layer<Tool.HandlersFor<Tools> | Page, never, Browser | Page> = /*#__PURE__*/ Layer.fresh(
  /*#__PURE__*/ Layer.unwrap(
    /*#__PURE__*/ Effect.map(
      Handlers.make,
      ({ handlers, page }) => Layer.merge(toolkit.toLayer(handlers), Layer.succeed(Page, page))
    )
  )
)

/**
 * The most pixels a model's screenshot has along its longer side: 1,280 unless changed. A larger viewport is shown smaller,
 * and the points that the model gives are scaled back.
 */
export const ScreenshotSize = Handlers.ScreenshotSize
