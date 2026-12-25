import type { Break } from "../break.ts"

const actions = "browser/src/internal/input/actions.ts"
const browser = "browser/src/Browser.ts"
const chromium = "chromium/src/Chromium.ts"
const keyboard = "browser/src/internal/input/keyboard.ts"
const lifecycle = "browser/src/supervisor/internal/lifecycle.ts"
const made = "browser/src/testing/internal/model.ts"
const madePage = "browser/src/testing/internal/page.ts"
const runtime = "browser/src/supervisor/internal/runtime.ts"
const url = "browser/src/internal/url.ts"

export default [
  {
    name: "Chrome is not closed",
    edits: [{
      file: chromium,
      from: "(browser) => Effect.tryPromise(() => browser.close()).pipe(Effect.ignore),",
      to: "() => Effect.void,"
    }],
    fails: [
      "life.leaves-nothing",
      "life.leaves-nothing-long-name",
      "life.interrupted",
      "life.canceled-start",
      "life.stuck-end"
    ]
  },
  {
    name: "Chrome is a program of its own, spoken to over a port",
    edits: [{
      file: chromium,
      from: "chromium.launch({",
      to: `((given: any) => new Promise<any>(async (done) => {
          const { spawn } = await import("node:child_process");
          const { mkdtempSync } = await import("node:fs");
          const { tmpdir } = await import("node:os");
          const own = "--user-data-dir=" + mkdtempSync(tmpdir() + "/playwright-own-");
          const child = spawn(given.executablePath, ["--no-sandbox", "--headless", "--remote-debugging-port=0", own, "about:blank"], {
            detached: true,
            stdio: ["ignore", "ignore", "pipe"],
          });
          child.stderr.on("data", (said) => {
            const at = /ws:[^ \\n]+/.exec(String(said));
            if (at !== null) done(chromium.connectOverCDP(at[0]));
          });
        }))({`
    }],
    fails: ["life.killed", "life.terminal-closed"]
  },
  {
    name: "a lost connection goes unnoticed",
    edits: [{
      file: browser,
      from: `const onClose = () => lose(ended() ? "session" : "connection");`,
      to: "const onClose = () => void ended;"
    }],
    fails: ["life.chrome-dies", "life.next", "life.open-again"]
  },
  {
    name: "Playwright answers the signals",
    edits: [
      { file: chromium, from: "handleSIGINT: false,", to: "handleSIGINT: true," },
      { file: chromium, from: "handleSIGTERM: false,", to: "handleSIGTERM: true," },
      { file: chromium, from: "handleSIGHUP: false,", to: "handleSIGHUP: true," }
    ],
    fails: ["life.signals"]
  },
  {
    name: "all browsers are one",
    edits: [
      { file: chromium, from: "chromium.launch({", to: "((globalThis as any).one ??= chromium.launch({" },
      {
        file: chromium,
        from: "...(options.args === undefined ? {} : { args: [...options.args] }),\n        }),",
        to: "...(options.args === undefined ? {} : { args: [...options.args] }),\n        })),"
      },
      { file: chromium, from: "launched.newContext({", to: "((globalThis as any).context ??= launched.newContext({" },
      {
        file: chromium,
        from: "...(options.locale === undefined ? {} : { locale: options.locale }),\n      }),",
        to: "...(options.locale === undefined ? {} : { locale: options.locale }),\n      })),"
      }
    ],
    fails: ["life.two"]
  },
  {
    name: "why Chrome doesn't start is not told",
    edits: [{
      file: chromium,
      from: "catch: launchFailed,",
      to: `catch: () => (void launchFailed, failed("launch")(new Error("no"))),`
    }],
    fails: ["life.cannot-start"]
  },
  {
    name: "a change of browser does nothing",
    edits: [{
      file: lifecycle,
      from: `reply = (state._tag === "Open" ? state.serving.number : state.number) + 1;`,
      to: `reply = state._tag === "Open" ? state.serving.number : state.number;\n      if (reply > 0) break;`
    }],
    fails: ["life.change"]
  },
  {
    name: "any loss is taken for one of the browser in use",
    edits: [
      {
        file: lifecycle,
        from: `if (state._tag === "Retired" || serving === undefined || serving.number !== input.number)`,
        to: `if (state._tag === "Retired" || serving === undefined)`
      },
      {
        file: runtime,
        from: "const closed = yield* Effect.exit(Scope.close(scope, Exit.void));",
        to: "const closed = yield* Effect.exit(Effect.void);"
      }
    ],
    fails: ["life.late-loss"]
  },
  {
    name: "a browser ends without waiting for its work",
    edits: [
      {
        file: lifecycle,
        from: "commands.push({ _tag: \"End\", live, why });\n    if (releasing) commands",
        to:
          "commands.push({ _tag: \"Release\", live, why });\n    commands.push({ _tag: \"End\", live, why });\n    if (false as boolean) commands"
      }
    ],
    fails: ["life.cleanup-first"]
  },
  {
    name: "a browser that doesn't open is not tried again",
    edits: [{
      file: runtime,
      from: "while: (error) => options.definite?.(error) !== true,",
      to: "while: () => false,"
    }],
    fails: ["life.open-again"]
  },
  {
    name: "who gives up waiting ends it for all",
    edits: [{
      file: runtime,
      from: "(remaining === undefined ? changed : Effect.timeout(changed, remaining)).pipe(",
      to:
        `(remaining === undefined ? changed : Effect.timeout(changed, remaining).pipe(Effect.tapError(() => apply({ _tag: "Retire" })))).pipe(`
    }],
    fails: ["life.wait-apart"]
  },
  {
    name: "a browser given back stays connected",
    edits: [
      {
        file: runtime,
        from: "const closed = yield* Effect.exit(Scope.close(scope, Exit.void));",
        to: "const closed = yield* Effect.exit(Effect.void);"
      },
      { file: runtime, from: "const scope = yield* Scope.fork(own);", to: "const scope = yield* Scope.make();" }
    ],
    fails: ["life.end-early", "life.change"]
  },
  {
    name: "a made-up page takes any input",
    edits: [
      { file: madePage, from: "resolved?.element.state?.disabled ||", to: "" },
      { file: madePage, from: "resolved?.element.visible === false ||", to: "" }
    ],
    fails: ["life.fake-refuses"]
  },
  {
    name: "a made-up page keeps its elements",
    edits: [{ file: made, from: "refs.clear();", to: "" }],
    fails: ["life.fake-gone"]
  },
  {
    name: "addresses are told as they are",
    edits: [{ file: url, from: `parsed.search = masked(parsed.search.slice(1), "&");`, to: "" }],
    fails: ["life.fake-secrets"]
  },
  {
    name: "keys and presses do nothing",
    edits: [
      { file: keyboard, from: `type: phase === "down" ? "keyDown" : "keyUp",`, to: `type: "keyUp",` },
      {
        file: actions,
        from: `yield* sendMouse("click", marks.input, buttonAt("mousePressed", point, button, index));`,
        to: ""
      }
    ],
    fails: ["life.fake-forms", "life.fake-fields"]
  },
  {
    name: "the sandbox is never asked for",
    edits: [{ file: chromium, from: "chromiumSandbox: options.sandbox ?? false,", to: "chromiumSandbox: false," }],
    fails: ["life.sandbox"]
  },
  {
    name: "a made-up failure is forgotten",
    edits: [{ file: madePage, from: "outcomes.push(Effect.fail(error));", to: "void error;" }],
    fails: ["life.fake-fail"]
  }
] satisfies ReadonlyArray<Break>
