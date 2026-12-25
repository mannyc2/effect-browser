/** The one way a reason becomes the error that a program sees. */
import { PageError, type Reason } from "../../PageError.ts"

/** For what the page can't have noticed: `Effect.mapError(couldnt("open a tab"))`. */
export const couldnt = (tried: string) => (reason: Reason): PageError =>
  new PageError({ tried, reason, reachedPage: false })
