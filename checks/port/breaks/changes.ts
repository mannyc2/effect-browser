import type { Break } from "../break.ts"

const inPage = "browser/src/internal/timeline"
const moment = "browser/src/timeline/Moment.ts"
const pictures = "browser/src/internal/pictures/pictures.ts"

export default [
  {
    name: "what comes isn't noticed",
    edits: [{ file: `${inPage}/marks.inpage.ts`, from: "content(node, batch.at, undefined, () => null);", to: "" }],
    fails: [
      "changes.busy-reader",
      "changes.notice",
      "changes.short-notice",
      "changes.short-notice-on-a-long-page",
      "changes.news-beside-a-ticker",
      "changes.burst",
      "changes.names-the-click",
      "moments.none-missed-or-twice"
    ]
  },
  {
    name: "a style's doing isn't noticed",
    edits: [{ file: `${inPage}/marks.inpage.ts`, from: "attribute(target, change, at);", to: "{}" }],
    fails: ["changes.shown-by-style", "changes.shown-by-opacity"]
  },
  {
    name: "what can't be seen counts",
    edits: [{
      file: `${inPage}/sight.inpage.ts`,
      from: "const { visible } = walked;",
      to: "const visible = (_: Element) => true;"
    }],
    fails: ["changes.unseen"]
  },
  {
    name: "a new text isn't noticed",
    edits: [{
      file: `${inPage}/marks.inpage.ts`,
      from: "content(owner, at, leaf ? words(owner.textContent) : undefined, () => {",
      to: "if (owner === null) content(owner, at, leaf ? words(owner.textContent) : undefined, () => {"
    }],
    fails: [
      "changes.never-at-rest",
      "changes.in-turn",
      "changes.next-page",
      "moments.picture-is-the-end",
      "moments.on-the-way"
    ]
  },
  {
    name: "whatever changes followed the last act",
    edits: [{
      file: `${inPage}/changes.inpage.ts`,
      from: "if (!changing && (local(input.target, element) || (after <= 500 && input.still)))",
      to: "if (changing || element !== null)"
    }],
    fails: ["changes.feed-not-blamed-on-a-click", "changes.tick-not-blamed-on-a-click"]
  },
  {
    name: "a secret field is like any other",
    edits: [{
      file: "browser/src/internal/reading/text.inpage.ts",
      from: `return unmask && !isSecret(element) ? value : "••••";`,
      to: `return unmask ? value : "••••";`
    }],
    fails: ["changes.secrets"]
  },
  {
    name: "what is typed as a secret is told",
    edits: [{
      file: "browser/src/internal/input/perform.ts",
      from: "info.text === undefined ? undefined : revealed ? info.text.slice(0, 200) : redacted,",
      to: "info.text,"
    }],
    fails: ["moments.secrets"]
  },
  {
    name: "the title isn't followed",
    edits: [{
      file: `${inPage}/marks.inpage.ts`,
      from: "if (document.title === title) return;",
      to: "if (title !== null) return;"
    }],
    fails: ["changes.title"]
  },
  {
    name: "what moved is gone and new",
    edits: [{ file: `${inPage}/marks.inpage.ts`, from: "(!text && !batch.left.has(node))", to: "!text" }],
    fails: ["changes.moved"]
  },
  {
    name: "a closed page's changes never end",
    edits: [
      {
        file: "browser/src/Change.ts",
        from: "import { type Effect, Function, Schema }",
        to: "import { Effect, Function, Schema }"
      },
      {
        file: "browser/src/Change.ts",
        from: "functionsOf(page).changes(options),",
        to: "functionsOf(page).changes(options).pipe(Effect.catchCause(() => Effect.never)),"
      }
    ],
    fails: ["changes.page-closes"]
  },
  {
    name: "a moment holds the last seconds, whatever the one before held",
    edits: [{ file: moment, from: "since: options.since ?? Duration.seconds(5),", to: "since: Duration.seconds(5)," }],
    fails: ["moments.none-missed-or-twice", "moments.at-rest"]
  },
  {
    name: "a moment has an old picture",
    edits: [{
      file: moment,
      from: "const frame = yield* Frame.read(page, { after: \"input\" });",
      to:
        "const frame = (page as any).first ?? (yield* Frame.read(page, { after: \"input\" }));\n  Object.defineProperty(globalThis, \"firstFrame\", { value: (globalThis as any).firstFrame ?? frame, configurable: true });\n  if ((globalThis as any).firstFrame !== frame) return new Frame.Frame({ ...frame, data: (globalThis as any).firstFrame.data });"
    }],
    fails: ["moments.picture-is-the-end"]
  },
  {
    name: "a moment tells of no acts",
    edits: [{
      file: moment,
      from: "  return new Moment({\n    ...window,",
      to: "  return new Moment({\n    ...window,\n    events: [],\n    changes: undefined,"
    }],
    fails: ["moments.click-that-leads-on"]
  },
  {
    name: "without a picture there is no moment",
    edits: [{
      file: moment,
      from: "pictured: Effect.result(pictureOf(page)).pipe(",
      to: "pictured: Effect.map(pictureOf(page), Result.succeed).pipe("
    }],
    fails: ["moments.no-picture"]
  },
  {
    name: "a moment's picture never comes where the page has just changed",
    edits: [{
      file: pictures,
      from: "const startedAt = now();",
      to: "const startedAt = now();\n      if (startedAt - page.activity.documentAt < 200) return yield* Effect.never;"
    }],
    fails: ["moments.on-the-way"]
  },
  {
    name: "a moment has no picture",
    edits: [{
      file: moment,
      from: "...moment.frames.flatMap((frame, index) => [",
      to: "...moment.frames.slice(1).flatMap((frame, index) => ["
    }],
    fails: ["moments.only-drawn"]
  }
] satisfies ReadonlyArray<Break>
