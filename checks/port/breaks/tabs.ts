import type { Break } from "../break.ts"

const actions = "browser/src/internal/input/actions.ts"
const browser = "browser/src/Browser.ts"
const clock = "browser/src/internal/clock.ts"
const connection = "browser/src/internal/cdp/connection.ts"
const context = "browser/src/internal/page/context.ts"
const dialogs = "browser/src/internal/page/dialogs.ts"
const dispatch = "browser/src/internal/input/dispatch.ts"
const openings = "browser/src/internal/page/openings.ts"
const perform = "browser/src/internal/input/perform.ts"
const pictures = "browser/src/internal/pictures/pictures.ts"
const quiescence = "browser/src/internal/pictures/quiescence.ts"
const url = "browser/src/internal/url.ts"

export default [
  {
    name: "tabs that a page opens are noticed after half a minute",
    edits: [{
      file: browser,
      from: ".withPermits(1)(registerPage(playwright))",
      to:
        ".withPermits(1)(Effect.andThen(Effect.promise(async () => { if (await playwright.opener()) await new Promise((done) => setTimeout(done, 30_000)); }), registerPage(playwright)))"
    }],
    fails: [
      "tabs.popup-by-click",
      "tabs.popup-written",
      "tabs.popup-used",
      "tabs.popup-used-other",
      "tabs.burst-by-page",
      "tabs.one-stuck",
      "tabs.cancel-click",
      "tabs.closes-itself",
      "tabs.close-twice"
    ]
  },
  {
    name: "only the first tabs of many are noticed",
    edits: [{
      file: browser,
      from: `context.on("page", register);`,
      to: `context.on("page", (one) => registrations.size < 9 ? register(one) : undefined);`
    }],
    fails: ["tabs.burst"]
  },
  {
    name: "a click doesn't wait for the tab it opens",
    edits: [
      {
        file: openings,
        from: "while (mark.registrations.length < mark.windows) yield* Deferred.await(mark.changed);",
        to: ""
      },
      { file: openings, from: "yield* Effect.forEach(mark.registrations, (registration) => registration);", to: "" }
    ],
    fails: ["tabs.popup-by-click"]
  },
  {
    name: "scripts for every document are not given",
    edits: [{
      file: browser,
      from: `yield* native("initScripts", () => context.addInitScript({ content }));`,
      to: "void content;"
    }],
    fails: ["tabs.init-popup"]
  },
  {
    name: "tabs are listed newest first",
    edits: [{
      file: browser,
      from: "const pages = Effect.sync(() => [...registry.values()]);",
      to: "const pages = Effect.sync(() => [...registry.values()].reverse());"
    }],
    fails: ["tabs.list"]
  },
  {
    name: "a closed tab stays in the list",
    edits: [{ file: browser, from: "registry.delete(playwright);", to: "" }],
    fails: ["tabs.list", "tabs.close-all", "tabs.crash-listed"]
  },
  {
    name: "a tab has another name for each program",
    edits: [{
      file: browser,
      from: "const id = targetInfo.targetId;",
      to: "const id = targetInfo.targetId + String(Math.random());"
    }],
    fails: ["tabs.names", "tabs.second-connection"]
  },
  {
    name: "a crash is taken for a closed tab",
    edits: [{ file: browser, from: "crashed = true;", to: "" }],
    fails: ["tabs.crash"]
  },
  {
    name: "a tab that was given up stays open",
    edits: [{
      file: browser,
      from: "register(playwright).pipe(Effect.onError(() => release(() => playwright.close()))),",
      to: "register(playwright),"
    }],
    fails: ["tabs.cancel-new"]
  },
  {
    name: "a page that didn't come wasn't asked for",
    edits: [{
      file: "browser/src/internal/page/navigation.ts",
      from: "reason: new NavigationFailed({ url, detail: error.reason.detail }),\n                  dispatched: true,",
      to: "reason: new NavigationFailed({ url, detail: error.reason.detail }),\n                  dispatched: false,"
    }],
    fails: ["tabs.goto-answer-lost"]
  },
  {
    name: "a lost connection goes unnoticed",
    edits: [{
      file: browser,
      from: `const onClose = () => lose(ended() ? "session" : "connection");`,
      to: "const onClose = () => void ended;"
    }],
    fails: ["tabs.drop", "tabs.drop-in-goto", "tabs.drop-in-click", "tabs.followers-end"]
  },
  {
    name: "a press is said not to have reached the page",
    edits: [{
      file: perform,
      from: `reason: error.reason,
                    dispatched: true,`,
      to: `reason: error.reason,
                    dispatched: false,`
    }],
    fails: ["tabs.drop-in-click"]
  },
  {
    name: "tabs of an ended browser still wait for it",
    edits: [
      { file: browser, from: `yield* Effect.addFinalizer(() => Effect.sync(() => lose("released")));`, to: "" },
      { file: browser, from: "for (const reject of inFlight) reject(gone());", to: "" },
      {
        file: browser,
        from: `const gone = () => new Error("Target page, context or browser has been closed");`,
        to: `const gone = () => new Error("something else");`
      }
    ],
    fails: ["tabs.after-end"]
  },
  {
    name: "a question before leaving is answered with no",
    edits: [{
      file: dialogs,
      from: `const accept = kind === "alert" || kind === "beforeunload";`,
      to: `const accept = kind === "alert";`
    }],
    fails: ["tabs.beforeunload"]
  },
  {
    name: "ending closes the tabs of a browser of someone else",
    edits: [{
      file: connection,
      from: "(browser) => Effect.tryPromise(() => browser.close()).pipe(Effect.ignore),",
      to: `(browser) =>
        Effect.tryPromise(async () => {
          for (const context of browser.contexts()) for (const page of context.pages()) await page.close();
          await browser.close();
        }).pipe(Effect.ignore),`
    }],
    fails: ["tabs.leaves-running", "tabs.second-connection", "tabs.stalled-end"]
  },
  {
    name: "connecting has no limit, and its answer no key",
    edits: [
      {
        file: connection,
        from: "const timeout = millisOf(options.connectTimeout ?? Duration.seconds(30));",
        to: "const timeout = millisOf(options.connectTimeout ?? Duration.seconds(30)) * 1000;"
      },
      { file: connection, from: "connector(endpoint, {", to: `connector(endpoint.replace(/[?].*$/, ""), {` }
    ],
    fails: ["tabs.never-answers", "tabs.connect-with-key"]
  },
  {
    name: "a failure to connect tells the whole address",
    edits: [{
      file: connection,
      from: "const redact = (message: string) => {",
      to: "const redact = (message: string) => {\n      if (message !== \"\") return message + endpoint;"
    }],
    fails: ["tabs.connect-secret"]
  },
  {
    name: "calls have ten times the time",
    edits: [{
      file: browser,
      from: `actionTimeout: yield* bound("actionTimeout", options.actionTimeout, Duration.seconds(10)),`,
      to: `actionTimeout: yield* bound("actionTimeout", undefined, Duration.seconds(300)),`
    }],
    fails: ["tabs.stalled", "tabs.busy-picture"]
  },
  {
    name: "each tab is given the usual size",
    edits: [{
      file: browser,
      from: "const viewport = options.viewport;",
      to: "const viewport = options.viewport ?? { width: 1280, height: 720 };"
    }],
    fails: ["tabs.own-size"]
  },
  {
    name: "a picture of a part takes the screen's size away",
    edits: [{ file: pictures, from: "if (screen !== undefined) return;", to: "if (screen === undefined) return;" }],
    fails: ["tabs.part-unseen"]
  },
  {
    name: "a picture is taken while the page is recorded",
    edits: [{
      file: quiescence,
      from: ".pipe(Effect.andThen(picture), Effect.provideService(Replies.Current, run)),",
      to: ".pipe(Effect.ignore, () => picture, Effect.provideService(Replies.Current, run)),"
    }],
    fails: ["tabs.part-not-live"]
  },
  {
    name: "addresses are told as they are",
    edits: [
      { file: url, from: `parsed.username = "";`, to: "" },
      { file: url, from: `parsed.search = masked(parsed.search.slice(1), "&");`, to: "" }
    ],
    fails: ["tabs.address-secrets", "tabs.address-failed", "tabs.moves"]
  },
  {
    name: "times follow the clock on the wall",
    edits: [{
      file: clock,
      from: "Number(clock.monotonicTimeNanosUnsafe()) / 1e6;",
      to: "clock.currentTimeMillisUnsafe();"
    }],
    fails: ["tabs.clock-back"]
  },
  {
    name: "an act counts its time by the clock of the test",
    edits: [
      {
        file: context,
        from: "const owned = Effect.provideService(Clock.Clock, clock);",
        to: "const owned = <A,>(self: A): A => (void clock, self);"
      },
      {
        file: actions,
        from: "if (hold > 0) yield* Effect.sleep(Duration.millis(hold));",
        to: "yield* Effect.sleep(Duration.millis(hold + 1));"
      }
    ],
    fails: ["tabs.test-clock"]
  },
  {
    name: "the page's script is taken from the program as it runs, not as it was built",
    edits: [{
      file: "browser/vite.config.ts",
      from: "plugins: [pageScript(), playwrightJpeg()],",
      to: "plugins: [playwrightJpeg()],"
    }],
    fails: ["tabs.bundled"]
  },
  {
    name: "a press does nothing",
    edits: [
      {
        file: actions,
        from: `yield* sendMouse("click", marks.input, buttonAt("mousePressed", point, button, index));`,
        to: ""
      },
      {
        file: dispatch,
        from: `const response = send("Input.dispatchMouseEvent", { ...event, ...stamp(estimate, at) });`,
        to: `const response = send("Input.dispatchMouseEvent", { ...event, x: 0, y: 0, ...stamp(estimate, at) });`
      }
    ],
    fails: ["tabs.behind"]
  },
  {
    name: "headers aren't sent",
    edits: [{
      file: "browser/src/internal/cdp/connection.ts",
      from: "...(headers === undefined ? {} : { headers: { ...headers } }),",
      to: ""
    }],
    fails: ["tabs.own-connector"]
  }
] satisfies ReadonlyArray<Break>
