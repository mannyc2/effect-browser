/** The one way a reason becomes the error that a program sees. */
import { PageError, type Reason } from "../../PageError.ts"

/** For what the page can't have noticed, unless told so: `Effect.mapError(couldnt("open a tab"))`. */
export const couldnt = (tried: string, reachedPage = false) => (reason: Reason): PageError =>
  new PageError({ tried, reason, reachedPage })
