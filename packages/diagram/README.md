# @effect-browser/diagram

Plays and records [effect-diagram](https://github.com/mannyc2/effect-diagram)'s films, callouts and characters over a
page that [effect-browser](https://github.com/mannyc2/effect-browser) drives:

```ts
const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  yield* Page.resize({ width: 1280, height: 720 })
  yield* Page.goto("https://shop.example")
  const line = yield* Script.plan(script, actor, first)
  const film = Film.make({ cast: [line], width: 1280, height: 720 })
  yield* Film.record(film).pipe(
    Stream.runForEach(({ frame, image }) => fs.writeFile(`out/${String(frame.index).padStart(4, "0")}.png`, image))
  )
}).pipe(Effect.provide(DiagramHost.layer))
```

- **Parts.** An element with a `data-testid` is a part by that name. `DiagramHost.Parts` names others by their locators.
  A name that means several elements is no part, and the script's plan says that it doesn't know it.
- **Places.** A film's are pixels of the document, however the page is scrolled. A press lands on its own point where
  that is on the part, and otherwise in the middle of the part. The film decides where the page is scrolled: one without
  a `scroll` line plays at the top of the page.
- **Time.** While a film is recorded, the page's timers, animation frames, dates and animations wait for it. The
  network, videos, workers and iframes don't. After each contact the film waits until the page is quiet, so what a press
  loads is there in the same frame. Provide the layer around `Page.goto`: timers that a page set before it can't be
  held.
- **Input.** It goes through `Page`, so guards see it. Of a part that is held and carried, they see only the way to it.
- **Pictures.** They are PNG, in the screen's own pixels, and show as much as the film does. A window that is smaller is
  an error. For a video, give them to ffmpeg: `ffmpeg -framerate 60 -i out/%04d.png -pix_fmt yuv420p film.mp4`.
  effect-diagram's `Video.encode` takes pixels, not PNG.
- **Fonts.** A scene is measured in a font that this computer may not have:
  `Effect.provideService(DiagramHost.Drawing, { fonts: [geist] })`, with `geist` from `effect-diagram/fonts/geist`.

`Film.perform` plays a film live, with the page in real time. Over a slow connection that lags, and a recorded film
doesn't.
