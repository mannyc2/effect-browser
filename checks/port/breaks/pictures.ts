import type { Break } from "../break.ts"

const pictures = "browser/src/internal/pictures/pictures.ts"
const capture = "browser/src/internal/pictures/capture.ts"
/** Has the library take regions as they come. */
const anyRegion = [
  {
    file: pictures,
    from: "yield* Schema.decodeEffect(Region)(requested).pipe(",
    to: "yield* Effect.succeed(requested as any).pipe("
  },
  {
    file: pictures,
    from: "if (region.x + region.width > size.width || region.y + region.height > size.height)",
    to: "if (size === undefined)"
  },
  {
    file: pictures,
    from: "return new Zoom({ page: id, region, image });",
    to: "return { page: id, region, image } as any;"
  }
]

export default [
  {
    name: "a page has one picture for ever",
    edits: [
      {
        file: pictures,
        from: "if (Option.isSome(reused)) return reused.value;",
        to: "if ((page as any).kept !== undefined) return (page as any).kept;"
      },
      {
        file: pictures,
        from: "return new Frame({\n        page: id,\n        data: image.data,",
        to: "return (page as any).kept = new Frame({\n        page: id,\n        data: image.data,"
      },
      {
        file: pictures,
        from: `(options.after === "input" ? Effect.succeed(Option.none<Frame>()) : reusable(options)).pipe(`,
        to: "Effect.succeed(Option.none<Frame>()).pipe("
      }
    ],
    fails: [
      "pictures.after-click",
      "pictures.after-click-far",
      "pictures.viewport"
    ]
  },
  {
    name: "the last live picture does, whatever its age",
    edits: [{
      file: pictures,
      from: "return Option.filter(latest, (frame) => {",
      to:
        "if (Option.isSome(latest)) (page as any).last = latest;\n      if (!(page as any).last) return latest;\n      return Option.filter((page as any).last as typeof latest, (frame) => {\n        if (frame !== undefined) return true;"
    }],
    fails: ["pictures.after-navigation", "pictures.after-the-last-move"]
  },
  {
    name: "the window has its usual size",
    edits: [{
      file: "browser/src/Browser.ts",
      from: "const viewport = options.viewport;",
      to: "const viewport = options.viewport && { width: 1280, height: 720 };"
    }],
    fails: ["pictures.long-window"]
  },
  {
    name: "a part lies elsewhere",
    edits: [
      {
        file: pictures,
        from: "...(crop === undefined ? {} : { clip: crop }),",
        to: "...(crop === undefined ? {} : { clip: { ...crop, x: Math.max(0, crop.x - 15) } }),"
      },
      { file: pictures, from: "x: pageX + rect.x,", to: "x: pageX + rect.x + 40," }
    ],
    fails: ["pictures.part", "pictures.fine-screen"]
  },
  {
    name: "a part's picture is given for another's",
    edits: [
      {
        file: pictures,
        from: "...(crop === undefined ? {} : { clip: crop }),",
        to: "...((page as any).crop ??= crop) === undefined || crop === undefined ? {} : { clip: (page as any).crop },"
      }
    ],
    fails: ["pictures.many-at-once"]
  },
  {
    name: "a page isn't drawn sharper",
    edits: [{ file: pictures, from: "scaled = scale;", to: "scaled = 0;" }],
    fails: ["pictures.sharp"]
  },
  {
    name: "any part is taken",
    edits: [...anyRegion, {
      file: pictures,
      from: "options.quality ?? 80,\n            region,",
      to: "options.quality ?? 80,\n            undefined,"
    }],
    fails: ["pictures.no-such-part", "pictures.outside"]
  },
  {
    name: "pictures resize the page",
    edits: [
      ...anyRegion,
      {
        file: pictures,
        from: "native(operation, run).pipe(\n      untilPainted,",
        to: `native(operation, async () => {
          const view = playwright.viewportSize();
          if (view !== null) {
            await playwright.setViewportSize({ ...view, height: view.height + 50 });
            await new Promise((done) => setTimeout(done, 100));
            await playwright.setViewportSize(view);
          }
          return run();
        }).pipe(\n      untilPainted,`
      }
    ],
    fails: ["pictures.unnoticed", "pictures.tall-part-unnoticed"]
  },
  {
    name: "a picture isn't tried again",
    edits: [{ file: pictures, from: "while: surfaceless,", to: "while: () => false," }],
    fails: ["pictures.before-first-paint"]
  },
  {
    name: "a picture is tried again whatever Chrome says",
    edits: [{ file: pictures, from: "while: surfaceless,", to: "while: () => true," }],
    fails: ["pictures.refused"]
  },
  {
    name: "a part's picture leaves the page cropped",
    edits: [{
      file: pictures,
      from: "...(crop === undefined ? {} : { clip: crop }),\n      }),",
      to:
        "...(crop === undefined ? {} : { clip: crop }),\n      }).then(async (data) => {\n        if (crop !== undefined) await playwright.setViewportSize({ width: 200, height: 100 });\n        return data;\n      }),"
    }],
    fails: ["pictures.after-many-at-once"]
  },
  {
    name: "a picture given up leaves the page cropped",
    edits: [{
      file: pictures,
      from: "native(operation, run).pipe(\n      untilPainted,",
      to: `native(operation, run).pipe(
      Effect.onInterrupt(() => Effect.promise(() => playwright.setViewportSize({ width: 200, height: 100 }))),
      untilPainted,`
    }],
    fails: ["pictures.canceled"]
  },
  {
    name: "a picture can't be given up",
    edits: [{
      file: pictures,
      from: `span("Frame.read"),\n      owned,`,
      to: `span("Frame.read"),\n      owned,\n      Effect.uninterruptible,`
    }],
    fails: ["pictures.stuck-page"]
  },
  {
    name: "a picture never comes where the page has just changed",
    edits: [{
      file: pictures,
      from: "const startedAt = now();",
      to: "const startedAt = now();\n      if (startedAt - page.activity.documentAt < 200) return yield* Effect.never;"
    }],
    fails: ["pictures.while-going"]
  },
  {
    name: "live pictures never start",
    edits: [{ file: capture, from: "current.transport.start(settingsOf(current)),", to: "Promise.resolve() as any," }],
    fails: [
      "pictures.covered-tab",
      "pictures.live",
      "pictures.live-again",
      "pictures.live-across-pages",
      "pictures.live-start-stalls"
    ]
  },
  {
    name: "parts get among the live pictures",
    edits: [{
      file: pictures,
      from: "}).pipe(capture.excluding, within(operation));",
      to: "}).pipe(within(operation));"
    }],
    fails: ["pictures.live-and-parts"]
  },
  {
    name: "live pictures don't follow the window's size",
    edits: [{
      file: "browser/src/internal/pictures/frame.ts",
      from: "const size = image ?? generation.size ?? device;",
      to: "const size = generation.size ?? device;"
    }],
    fails: ["pictures.live-resized"]
  },
  {
    name: "live pictures queue up for a slow reader",
    edits: [{
      file: capture,
      from: "yield* Queue.sliding<Envelope>(subscriberCapacity);",
      to: "yield* Queue.unbounded<Envelope>();"
    }],
    fails: ["pictures.live-slow-reader"]
  },
  {
    name: "one who joins gets nothing until the page moves",
    edits: [{ file: capture, from: "        current: lease.frame,", to: "        current: undefined," }],
    fails: ["pictures.live-two-readers"]
  },
  {
    name: "live pictures don't end with the page",
    edits: [{
      file: capture,
      from: "stream: frames(lease.subscription, lease.baseline, why, lost),",
      to: "stream: frames(lease.subscription, lease.baseline, why, lost).pipe(Stream.catchCause(() => Stream.never)),"
    }],
    fails: ["pictures.live-page-closes"]
  },
  {
    name: "live pictures have a time of another clock",
    edits: [{
      file: "browser/src/internal/pictures/frame.ts",
      from: "toHostTime(estimate, timestamp);",
      to: "toHostTime(estimate, timestamp) - 2000;"
    }],
    fails: ["pictures.live-times", "pictures.live-times-of-another-clock"]
  },
  {
    name: "a drawing canvas counts as still",
    edits: [{
      file: "browser/src/timeline/Stillness.ts",
      from: "const quiet = (millis: number) =>\n      Effect.gen(function* () {",
      to: "const quiet = (millis: number) =>\n      Effect.gen(function* () {\n        if (millis > 0) return;"
    }],
    fails: ["pictures.still"]
  },
  {
    name: "a picture that can't be read is passed over",
    edits: [{
      file: "browser/src/internal/pictures/capture.ts",
      from: "const decoded = Base64.decode(native.data);",
      to: "const decoded = Base64.decode(native.data);\n    if (Result.isFailure(decoded)) return;"
    }],
    fails: ["pictures.malformed"]
  },
  {
    name: "all pictures are JPEGs",
    edits: [{
      file: "browser/src/internal/pictures/pictures.ts",
      from: `send("Page.captureScreenshot", {\n        format,`,
      to: `send("Page.captureScreenshot", {\n        format: "jpeg",`
    }],
    fails: ["pictures.png"]
  }
] satisfies ReadonlyArray<Break>
