import { Act, Locator, Page } from "effect-browser"

export const handOver = Act.pauseUntil(Page.waitFor(Locator.text(/Welcome/)))
