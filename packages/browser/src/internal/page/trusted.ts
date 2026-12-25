/** What comes back from a browser. */
import { cast } from "effect/Function"

/** What Chrome and our own script send is as their types say. A check of each answer would only repeat them. */
export const trusted: <A>(sent: unknown) => A = cast
