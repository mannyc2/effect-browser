import { type DateTime, type Effect, Stream } from "effect"
import { Page } from "effect-browser"

// Page.screencast skips to the newest picture whenever its reader has been busy.
export const live = (encode: (jpeg: Uint8Array, shownAt: DateTime.Utc) => Effect.Effect<void>) =>
  Page.screencast.pipe(Stream.runForEach((shot) => encode(shot.data, shot.shownAt)))
