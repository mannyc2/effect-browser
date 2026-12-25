# @effect-browser/chromium

Starts the Chrome on this machine for [effect-browser](https://github.com/mannyc2/effect-browser), whose README is the manual:

```ts
program.pipe(Effect.provide(Chromium.layer), Effect.provide(NodeServices.layer))
```

It takes the Chromium that `CHROMIUM_PATH` names, or the Chrome or Chromium installed in a usual place on a Mac or on Linux.
