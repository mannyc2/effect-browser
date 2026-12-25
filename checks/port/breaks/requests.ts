import type { Break } from "../break.ts"

const file = "browser/src/internal/page/requests.ts"
export default [
  {
    name: "no request is held back",
    edits: [{ file, from: "patterns: policy.patterns.map((urlPattern) => ({ urlPattern })),", to: "patterns: []," }],
    fails: [
      "requests.redirects",
      "requests.popups",
      "requests.frames",
      "requests.workers",
      "requests.farewells",
      "requests.forms",
      "requests.answers",
      "requests.empty-answer",
      "requests.bodies",
      "requests.rule-throws",
      "requests.rule-hangs",
      "requests.burst",
      "requests.told"
    ]
  },
  {
    name: "what is open already isn't told of the rules",
    edits: [{ file, from: "yield* owner.refresh;", to: "" }],
    fails: [
      "requests.older-dedicated-worker",
      "requests.older-service-worker",
      "requests.older-pages",
      "requests.added-later"
    ]
  },
  {
    name: "a shared worker that runs already is no hindrance",
    edits: [{
      file: "browser/src/internal/page/request-owner.ts",
      from: `if (targets.some((target) => target.type === "shared_worker"))`,
      to: "if (false)"
    }],
    fails: ["requests.older-shared-worker"]
  },
  {
    name: "a request that waits goes on when the rules end",
    edits: [
      { file, from: `owned ? "Fetch.failRequest" : "Fetch.continueRequest",`, to: `"Fetch.continueRequest",` },
      { file, from: `owned ? { errorReason: "BlockedByClient" } : {},`, to: "{}," },
      {
        file,
        from: `onFailure: () => reply(paused, "Fetch.failRequest", { errorReason: "BlockedByClient" }),`,
        to: `onFailure: () => reply(paused, "Fetch.continueRequest", {}),`
      }
    ],
    fails: ["requests.rule-ends", "requests.rule-ends-beacon", "requests.rule-ends-service-worker"]
  },
  {
    name: "an impossible answer is no answer",
    edits: [{
      file,
      from: `? deny(paused, "request fulfillment is invalid or exceeds 8MB")`,
      to: "? Effect.void"
    }],
    fails: ["requests.impossible-answer"]
  },
  {
    name: "a rule reads what there is of a body",
    edits: [
      {
        file,
        from: "if (entry.bytes === undefined) return undefined;",
        to: "if (entry.bytes === undefined) continue;"
      },
      {
        file,
        from: "if (request.postData === undefined || request.postDataEntries === undefined) return undefined;",
        to: `if (request.postDataEntries === undefined) return "";`
      },
      { file, from: "return text === request.postData ? text : undefined;", to: "return text.slice(0, 1000);" }
    ],
    fails: ["requests.large-bodies", "requests.picked-files"]
  },
  {
    name: "a request that is gone ends the rules",
    edits: [{
      file,
      from: "if (!(cause instanceof Error && /Invalid InterceptionId\\.?$/.test(cause.message)))",
      to: "if (true)"
    }],
    fails: ["requests.answer-too-late"]
  },
  {
    name: "a browser that asks for permission always gets it",
    edits: [{
      file,
      from: `if (decision._tag === "Allowed") return reply(paused, "Fetch.continueRequest", {}, true);`,
      to: `if (decision._tag === "Allowed" && paused.request.method === "OPTIONS")
          return reply(paused, "Fetch.fulfillRequest", {
            responseCode: 204,
            responseHeaders: [
              { name: "access-control-allow-origin", value: "*" },
              { name: "access-control-allow-methods", value: "DELETE" },
            ],
          }, true);
        if (decision._tag === "Allowed") return reply(paused, "Fetch.continueRequest", {}, true);`
    }],
    fails: ["requests.asking-other-sites"]
  },
  {
    name: "a password in an address breaks the rule",
    edits: [{
      file,
      from: "return policy.decide({",
      to: "new Request(paused.request.url);\n\n      return policy.decide({"
    }],
    fails: ["requests.address-with-password"]
  },
  {
    name: "a browser that can't hold requests back is as good",
    edits: [{
      file,
      from: "    }),\n  );\n  yield* owner.refresh;",
      to: "    }),\n  ).pipe(Effect.ignore);\n  yield* owner.refresh.pipe(Effect.ignore);"
    }],
    fails: ["requests.no-rules-possible"]
  },
  {
    name: "no cookie is ever there",
    edits: [{
      file: "browser/src/Browser.ts",
      from: "cookies.some((cookie) => cookie.name === name)",
      to: "cookies.some((cookie) => cookie.name === name && cookie.name === \"\")"
    }],
    fails: ["requests.cookie"]
  },
  {
    name: "every request is the program's own",
    edits: [{
      file: "browser/src/internal/page/request-owner.ts",
      from: "return direct.targetInfo.browserContextId === owned",
      to: "return direct.targetInfo.browserContextId !== undefined"
    }],
    fails: ["requests.two-programs"]
  },
  {
    name: "rules wait for ever for Chrome's word",
    edits: [{ file, from: "duration: bound,", to: "duration: Duration.hours(1)," }],
    fails: ["requests.setup-in-time"]
  },
  {
    name: "a body that isn't text is passed on as if it were",
    edits: [
      {
        file,
        from: "if (request.postData === undefined || request.postDataEntries === undefined) return undefined;",
        to: "if (request.postDataEntries === undefined) return undefined;"
      },
      { file, from: "{ fatal: true }", to: "{ fatal: false }" },
      { file, from: "return text === request.postData ? text : undefined;", to: "return text;" }
    ],
    fails: ["requests.binary-bodies"]
  }
] satisfies ReadonlyArray<Break>
