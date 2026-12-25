import type { Break } from "../break.ts"

const src = "browser/src"
export default [
  {
    name: "the guard is never asked",
    edits: [{ file: `${src}/Browser.ts`, from: "guard: options.guard,", to: "guard: undefined," }],
    fails: [
      "guard.refuses-all",
      "guard.told",
      "guard.throws",
      "guard.every-tab",
      "guard.pause-in-guard"
    ]
  },
  {
    name: "an approval is never looked at again",
    edits: [{
      file: `${src}/internal/input/guard.ts`,
      from: `const check = (options: Script.ValidationOptions = {}) =>
        evaluateIn(`,
      to: `const check = (_: Script.ValidationOptions = {}) => Effect.void as any;
      const unused = (options: Script.ValidationOptions = {}) =>
        evaluateIn(`
    }, {
      file: `${src}/internal/input/guard.ts`,
      from: "(approval === undefined ? current(operation) : Effect.succeed(approval.contextId)).pipe(",
      to: "current(operation).pipe("
    }],
    fails: [
      "guard.renamed-meanwhile",
      "guard.renamed-quickly",
      "guard.point-covered-quickly",
      "guard.link-meanwhile",
      "guard.link-quickly",
      "guard.cursor-meanwhile",
      "guard.cursor-quickly",
      "guard.typing-quickly"
    ]
  },
  {
    name: "a refusal says what was to be typed",
    edits: [{
      file: `${src}/internal/input/perform.ts`,
      from: "Effect.mapError((reason) => undispatched(name, reason)),",
      to:
        "Effect.mapError((reason: any) => undispatched(name, new reason.constructor({ detail: String((value as any).text) }))),"
    }],
    fails: ["guard.secret-in-errors"]
  },
  {
    name: "an approval holds for the next page",
    edits: [{
      file: `${src}/internal/input/guard.ts`,
      from: "const validate = check().pipe(",
      to: `const validate = Effect.succeed({
        contextId: undefined as any,
        check: () => Effect.void,
      }).pipe(`
    }, {
      file: `${src}/internal/input/guard.ts`,
      from: "Effect.as<Approval>({\n          contextId,\n          check,\n        }),",
      to: "Effect.map((approval) => approval as Approval),"
    }, {
      file: `${src}/internal/input/guard.ts`,
      from: "(approval === undefined ? current(operation) : Effect.succeed(approval.contextId)).pipe(",
      to: "current(operation).pipe("
    }, {
      file: `${src}/internal/input/targets.inpage.ts`,
      from: "const ref = target;\n    const element = lookup(ref);",
      to: "const ref = target;\n    const element = lookup(ref) ?? document.querySelector(\"button\") ?? undefined;"
    }],
    fails: ["guard.page-meanwhile"]
  },
  {
    name: "nothing passes once a guard was asked",
    edits: [{
      file: `${src}/internal/input/guard.ts`,
      from: "const validate = check().pipe(",
      to: `const validate = failWith(action, new NotActionable({ detail: "broken" })).pipe(`
    }],
    fails: ["guard.moved-meanwhile"]
  },
  {
    name: "guards decide one at a time in the whole browser",
    edits: [{
      file: `${src}/internal/input/perform.ts`,
      from: "yield* guard(plan.request).pipe(",
      to: `if ((globalThis as any).asking) return yield* Effect.never
              ;(globalThis as any).asking = true
              yield* guard(plan.request).pipe(Effect.ensuring(Effect.sync(() => { (globalThis as any).asking = false })),`
    }],
    fails: ["guard.other-tab-goes-on"]
  },
  {
    name: "one tab at a time",
    edits: [{
      file: `${src}/internal/input/gate.ts`,
      from: `if (state._tag !== "Open" || options.closedBy() !== undefined)
          return`,
      to: `if (state._tag !== "Open" || options.closedBy() !== undefined || state.inputs.size > 0)
          return`
    }],
    fails: ["guard.navigation-holds-its-tab-only", "guard.typing-holds-its-tab-only", "guard.stuck-tab"]
  },
  {
    name: "a person's hold keeps nothing out",
    edits: [
      {
        file: `${src}/internal/input/gate.ts`,
        from: `state._tag === "Open" && options.closedBy() === undefined
        ? Effect.void`,
        to: `options.closedBy() === undefined
        ? Effect.void`
      },
      {
        file: `${src}/internal/input/gate.ts`,
        from: `if (state._tag !== "Open" || options.closedBy() !== undefined)
          return`,
        to: `if (options.closedBy() !== undefined)
          return`
      },
      {
        file: `${src}/internal/input/gate.ts`,
        from: `          : Effect.fail(error(operation)),
      ),
    enter`,
        to: `          : Effect.never,
      ),
    enter`
      }
    ],
    fails: ["guard.pause-all", "guard.pause-queue", "guard.pause-twice", "guard.pause-while-deciding"]
  },
  {
    name: "a person gets the browser in the middle of an act",
    edits: [{
      file: `${src}/internal/input/gate.ts`,
      from: "return state.inputs.size === 0\n        ? { _tag: \"Held\", claims: new Set([input.id]), stopped }",
      to: "return state.inputs.size >= 0\n        ? { _tag: \"Held\", claims: new Set([input.id]), stopped }"
    }],
    fails: ["guard.pause-for-lost-reply", "guard.pause-mid-act", "guard.pause-given-up"]
  },
  {
    name: "a second hold waits for the first",
    edits: [{
      file: `${src}/internal/input/gate.ts`,
      from: `if (current._tag === "Held") return current.stopped;`,
      to: `if (current._tag === "Held" && current.claims.size > 1) yield* Effect.never;
          if (current._tag === "Held") return current.stopped;`
    }],
    fails: ["guard.pause-nested"]
  },
  {
    name: "waiting to hold can't be given up",
    edits: [{
      file: `${src}/internal/input/gate.ts`,
      from: "            Effect.interruptible,\n            Effect.filterOrFail(",
      to: "            Effect.filterOrFail("
    }],
    fails: ["guard.pause-given-up"]
  },
  {
    name: "nobody hears that the browser is lost",
    edits: [{
      file: `${src}/internal/page/context.ts`,
      from: "options.untilLost(track(run()))",
      to: "track(run()).catch(() => new Promise<never>(() => {}))"
    }],
    fails: ["guard.pause-lost"]
  },
  {
    name: "a navigation that was given up goes on",
    edits: [{
      file: `${src}/internal/page/context.ts`,
      from: `native("stopLoading", () => send("Page.stopLoading")).pipe(`,
      to: `native("stopLoading", () => Promise.resolve()).pipe(`
    }],
    fails: [
      "guard.goto-given-up",
      "guard.goto-comes-late",
      "guard.reload-comes-late",
      "guard.back-comes-late",
      "guard.link-comes-late",
      "guard.link-never-comes"
    ]
  },
  {
    name: "going somewhere asks the page first",
    edits: [
      {
        file: `${src}/internal/page/navigation.ts`,
        from: `const run = () => playwright.goto(parsed.href, { waitUntil: "domcontentloaded", timeout: 0 });`,
        to:
          `const run = () => playwright.evaluate("1").then(() => playwright.goto(parsed.href, { waitUntil: "domcontentloaded", timeout: 0 }));`
      },
      {
        file: `${src}/internal/page/context.ts`,
        from: `native("stopLoading", () => send("Page.stopLoading")).pipe(`,
        to: `native("stopLoading", () => Promise.resolve()).pipe(`
      }
    ],
    fails: ["guard.goto-another", "guard.leaves-for-nothing"]
  },
  {
    name: "going back to nothing counts as done",
    edits: [{
      file: `${src}/internal/page/navigation.ts`,
      from: "if (previous === undefined) return yield* noPrevious;\n      const plan",
      to: "const plan"
    }, {
      file: `${src}/internal/page/navigation.ts`,
      from: "if (current === undefined || previous === undefined) return yield* noPrevious;",
      to: "if (current === undefined || previous === undefined) return;"
    }],
    fails: ["guard.back-with-nothing"]
  },
  {
    name: "nobody waits for a turn",
    edits: [{
      file: `${src}/internal/page/lane.ts`,
      from: `if (ticket.kind === "write" ? turn._tag !== "Free" : turn._tag === "Writing") break;`,
      to: ""
    }],
    fails: ["guard.read-after-act"]
  },
  {
    name: "what can't be done now fails",
    edits: [{
      file: `${src}/internal/page/lane.ts`,
      from: `"effect-browser/internal/page/FailFast", {
  defaultValue: () => false,`,
      to: `"effect-browser/internal/page/FailFast", {
  defaultValue: () => true,`
    }],
    fails: ["guard.act-during-navigation"]
  },
  {
    name: "the last who asked goes first",
    edits: [{
      file: `${src}/internal/page/lane.ts`,
      from: "queue = [...queue, input.ticket];",
      to: "queue = [input.ticket, ...queue];"
    }],
    fails: ["guard.in-order"]
  },
  {
    name: "an act goes on though it was given up",
    edits: [{
      file: `${src}/internal/input/perform.ts`,
      from: "restore((page.inputGate?.check(name) ?? Effect.void).pipe(Effect.andThen(action))),",
      to: "(page.inputGate?.check(name) ?? Effect.void).pipe(Effect.andThen(action)),"
    }],
    fails: ["guard.given-up", "guard.waiting-given-up", "guard.click-given-up", "guard.typing-given-up"]
  },
  {
    name: "nothing is let go at the end",
    edits: [{
      file: `${src}/internal/page/replies.ts`,
      from: "for (const entry of held.toReversed()) submit(entry.release);",
      to: ""
    }],
    fails: ["guard.drag-given-up"]
  },
  {
    name: "a reading can't be given up",
    edits: [{
      file: `${src}/internal/page/lane.ts`,
      from: "return yield* restore(effect).pipe(",
      to: `return yield* (kind === "read" ? effect : restore(effect)).pipe(`
    }, {
      file: `${src}/internal/page/scripts.ts`,
      from: `}).pipe(page.within("read")),`,
      to: "}),"
    }],
    fails: ["guard.reading-given-up"]
  },
  {
    name: "what is gone is taken for another",
    edits: [{
      file: `${src}/internal/input/targets.inpage.ts`,
      from: "const ref = target;\n    const element = lookup(ref);",
      to: "const ref = target;\n    const element = lookup(ref) ?? document.querySelector(\"button\") ?? undefined;"
    }],
    fails: ["guard.found-on-old-page"]
  },
  {
    name: "a script that was cut short counts as thrown",
    edits: [
      {
        file: `${src}/internal/page/scripts.ts`,
        from: `if (value._tag === "Failure" && contextGone(value.failure)) {`,
        to: "if (false) {"
      },
      {
        file: `${src}/internal/page/scripts.ts`,
        from: "if (document() !== before) continue;",
        to: ""
      },
      {
        file: `${src}/internal/page/scripts.ts`,
        from: "contextGone(error)\n      ?",
        to: "false\n      ?"
      }
    ],
    fails: ["guard.script-cut-short", "guard.script-cut-short-by-another-site"]
  },
  {
    name: "acts aren't checked",
    edits: [{
      file: `${src}/internal/page/page.ts`,
      from: "const perform = ActionPort.checked((action) =>",
      to: "const perform = ((f: any) => (action: any) => f(JSON.parse(JSON.stringify(action))))((action: any) =>"
    }],
    fails: ["guard.no-such-point"]
  },
  {
    name: "there is no limit on tabs",
    edits: [{ file: `${src}/Browser.ts`, from: "maxPages === undefined\n      ? opened", to: "true\n      ? opened" }],
    fails: ["guard.tab-limit"]
  },
  {
    name: "the second press of a double-click goes to whatever is there",
    edits: [{ file: `${src}/internal/input/actions.ts`, from: "if (index > 1)", to: "if (index > 9)" }],
    fails: ["guard.double-click-replaced"]
  },
  {
    name: "a control inside the approved one may get the press",
    edits: [{
      file: `${src}/internal/input/guard.inpage.ts`,
      from: "const nested = nestedControl(element, hit);",
      to: "const nested = nestedControl(element, element);"
    }],
    fails: ["guard.nested-on-arrival"]
  },
  {
    name: "nobody looks what is at the point when it is pressed",
    edits: [{
      file: `${src}/internal/input/guard.inpage.ts`,
      from: "JSON.stringify(bindings(current.targets)) !== JSON.stringify(bindings(prepared.targets))",
      to: "false"
    }, {
      file: `${src}/internal/input/guard.inpage.ts`,
      from: "if (element === undefined || hit === null || !receives(element, hit))",
      to: "if (element === undefined || hit === null)"
    }],
    fails: ["guard.covered-at-a-point", "guard.point-meanwhile"]
  },
  {
    name: "a guard isn't told where back leads",
    edits: [{
      file: `${src}/internal/page/navigation.ts`,
      from: "{ destination: Url.redact(previous.url) }",
      to: "{}"
    }],
    fails: ["guard.back-told-where"]
  },
  {
    name: "nobody looks again where back leads",
    edits: [{
      file: `${src}/internal/page/navigation.ts`,
      from: "const latest = yield* history;",
      to: "const latest = before;"
    }],
    fails: ["guard.back-meanwhile"]
  },
  {
    name: "an approval is for the page's very words",
    edits: [{
      file: `${src}/internal/input/guard.inpage.ts`,
      from: "url: boundUrl(location.href),",
      to: `url: boundUrl(location.href) + "?" + document.body.innerText,`
    }],
    fails: ["guard.live-page", "guard.live-card"]
  },
  {
    name: "a guard that decides keeps its page's turn",
    edits: [{
      file: `${src}/internal/input/perform.ts`,
      from: "yield* guard(plan.request).pipe(",
      to: "yield* lane.write(name, Duration.minutes(5))(guard(plan.request)).pipe("
    }],
    fails: ["guard.page-free-while-deciding"]
  },
  {
    name: "what covers the approved thing may get the press",
    edits: [{
      file: `${src}/internal/input/guard.inpage.ts`,
      from: "if (element === undefined || hit === null || !receives(element, hit))",
      to: "if (element === undefined || hit === null)"
    }],
    fails: ["guard.covered-on-arrival"]
  },
  {
    name: "nobody looks again where a form is sent",
    edits: [{
      file: `${src}/internal/input/guard.inpage.ts`,
      from: "form === null ? null : boundUrl(form.action),",
      to: "null,"
    }, {
      file: `${src}/internal/input/guard.inpage.ts`,
      from: "formDestination === undefined ? undefined : boundUrl(formDestination),",
      to: "undefined,"
    }, {
      file: `${src}/internal/input/guard.inpage.ts`,
      from: ": boundUrl(current.destination) !== boundUrl(prepared.destination)) ||",
      to: ": false) ||"
    }],
    fails: ["guard.form-meanwhile", "guard.button-address-meanwhile"]
  },
  {
    name: "a page's route counts as a place on the page",
    edits: [{
      file: `${src}/internal/input/guard.inpage.ts`,
      from: "return hash === -1 || /^#[/!]/.test(url.slice(hash)) ? url : url.slice(0, hash);",
      to: "return hash === -1 ? url : url.slice(0, hash);"
    }],
    fails: ["guard.route-meanwhile"]
  },
  {
    name: "the guard's time counts as input's own",
    edits: [{
      file: `${src}/internal/input/perform.ts`,
      from: "yield* guard(plan.request).pipe(",
      to:
        "yield* guard(plan.request).pipe(Effect.timeoutOrElse({ duration: timeout, orElse: () => timedOut(name, timeout) }),"
    }],
    fails: ["guard.allowed-late"]
  },
  {
    name: "a refused act is told as done",
    edits: [{ file: `${src}/internal/input/perform.ts`, from: "ok: Exit.isSuccess(exit),", to: "ok: true," }],
    fails: ["guard.refusal-told"]
  },
  {
    name: "a title takes its time",
    edits: [{
      file: `${src}/internal/page/navigation.ts`,
      from: `const title = native("title", () => send("Page.getNavigationHistory")).pipe(`,
      to: `const title = Effect.delay(native("title", () => send("Page.getNavigationHistory")), "5 seconds").pipe(`
    }],
    fails: ["guard.title-while-reading"]
  }
] satisfies ReadonlyArray<Break>
