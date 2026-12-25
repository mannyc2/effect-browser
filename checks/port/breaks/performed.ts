import type { Break } from "../break.ts"

const actions = "browser/src/internal/input/actions.ts"
const guard = "browser/src/internal/input/guard.inpage.ts"
const motion = "browser/src/presentation/Motion.ts"
const perform = "browser/src/internal/input/perform.ts"
const pointer = "browser/src/internal/input/pointer.ts"
const presentation = "browser/src/presentation/Presentation.ts"
const style = "browser/src/InputStyle.ts"
const targets = "browser/src/internal/input/targets.ts"

export default [
  {
    name: "the pointer jumps",
    edits: [{
      file: style,
      from: "glide: (from, to) => options.motion.plan(from, to),",
      to: "glide: (from, to) => Effect.succeed([{ ...to, afterMillis: 0 }]),"
    }],
    fails: ["performed.travels", "performed.like-a-hand", "performed.own-path", "performed.two-tabs"]
  },
  {
    name: "each way of the pointer starts in the middle of the page",
    edits: [{ file: pointer, from: "MutableRef.set(drawn, Option.some(last));", to: "" }],
    fails: ["performed.goes-on-from-there"]
  },
  {
    name: "chance isn't the program's",
    edits: [{
      file: motion,
      from: "const angle = ((yield* normal) * Math.PI) / 60;",
      to: "const angle = Math.random() * 1.5;"
    }],
    fails: ["performed.same-again"]
  },
  {
    name: "a way of no length is planned as any other",
    edits: [{ file: motion, from: "if (distance * scale < 2) return [{ ...to, afterMillis: 0 }];", to: "" }],
    fails: ["performed.stays-put"]
  },
  {
    name: "keys are typed at once",
    edits: [{
      file: style,
      from: "typing: (text) => typing(text, gap),",
      to: "typing: (text) => plain.typing(text, false),"
    }],
    fails: ["performed.pace-of-keys"]
  },
  {
    name: "nothing is held down",
    edits: [
      { file: style, from: "hold: pressHold,", to: "hold: Effect.succeed(0)," },
      { file: style, from: "const released = due + (yield* keyHold);", to: "const released = due;" }
    ],
    fails: ["performed.holds-a-press"]
  },
  {
    name: "the wheel turns at once",
    edits: [{ file: style, from: "wheel: bursts,", to: "wheel: plain.wheel," }],
    fails: ["performed.wheel"]
  },
  {
    name: "the wheel falls short",
    edits: [{ file: pointer, from: "deltaY: step.dy,", to: "deltaY: step.dy * 0.8," }],
    fails: ["performed.wheel", "performed.own-wheel"]
  },
  {
    name: "a path may end anywhere, and a press is where it ended",
    edits: [
      {
        file: pointer,
        from: "if (samples.at(-1)?.x !== to.x || samples.at(-1)?.y !== to.y) return yield* invalid;",
        to: ""
      },
      {
        file: "browser/src/internal/input/dispatch.ts",
        from: `send("Input.dispatchMouseEvent", { ...event,`,
        to:
          `send("Input.dispatchMouseEvent", { ...event, ...(event.type === "mousePressed" || event.type === "mouseReleased" ? Option.getOrElse(MutableRef.get(pointer), () => point) : {}),`
      }
    ],
    fails: ["performed.path-that-misses"]
  },
  {
    name: "what is out of view jumps into it",
    edits: [{ file: targets, from: "if (plan === null) break;", to: "break;" }],
    fails: ["performed.scrolls-to-it"]
  },
  {
    name: "only the wheel scrolls",
    edits: [{
      file: targets,
      from: `yield* resolve(operation, target, approval);
    yield* settling.settle(operation, before);`,
      to: "yield* settling.settle(operation, before);"
    }],
    fails: ["performed.wheel-that-does-nothing"]
  },
  {
    name: "a guard's refusal doesn't matter",
    edits: [{ file: perform, from: "Effect.mapError((reason) => undispatched(name, reason)),", to: "Effect.ignore," }],
    fails: ["performed.refused-stays-put"]
  },
  {
    name: "nobody looks whether the approved thing is still the same",
    edits: [{
      file: guard,
      from: `      current.url !== prepared.url ||
      (current.destination === undefined || prepared.destination === undefined
        ? current.destination !== prepared.destination
        : boundUrl(current.destination) !== boundUrl(prepared.destination)) ||
      JSON.stringify(current.facts) !== JSON.stringify(prepared.facts) ||
      JSON.stringify(bindings(current.targets)) !== JSON.stringify(bindings(prepared.targets))`,
      to: "      false"
    }],
    fails: [
      "performed.changed-on-the-way",
      "performed.changed-while-scrolled",
      "performed.link-changed-while-scrolled",
      "performed.changed-under-the-pointer"
    ]
  },
  {
    name: "a drag needs both ends in view",
    edits: [{
      file: actions,
      from: `yield* targetFor("drag", from, approval, marks);
          yield* targetFor("drag", to, approval, marks);`,
      to: ""
    }],
    fails: ["performed.drag-out-of-view"]
  },
  {
    name: "a drag presses before it knows where it ends",
    edits: [{
      file: actions,
      from: `const start = yield* resolve("drag", from, approval, false);`,
      to: `const start = yield* resolve("drag", from, approval);
          yield* sendMouse("drag", marks.input, buttonAt("mousePressed", start.point));`
    }],
    fails: ["performed.drag-too-far"]
  },
  {
    name: "the time to show an act counts as input's own",
    edits: [{ file: perform, from: "presented += Math.max(0, millis);", to: "" }],
    fails: ["performed.longer-than-input-may-wait"]
  },
  {
    name: "no pause before an act",
    edits: [{ file: presentation, from: "if (left > 0)", to: "if (left > 1e9)" }],
    fails: ["performed.pause-before", "performed.pause-for-news"]
  },
  {
    name: "the same pause everywhere",
    edits: [{
      file: presentation,
      from: "InputStyle.pause(medians[kind], spread[kind])",
      to: "InputStyle.pause(medians.expected, spread.expected)"
    }],
    fails: ["performed.pause-for-news"]
  },
  {
    name: "the program isn't told before the pointer goes",
    edits: [{ file: perform, from: "if (style.lead !== undefined) yield* style.lead(event);", to: "" }],
    fails: ["performed.told-before-it-goes"]
  },
  {
    name: "each key waits for the page's answer",
    edits: [{
      file: actions,
      from: "yield* typeEvent(marks.input, event, secret);",
      to: `yield* typeEvent(marks.input, event, secret);
              yield* flush("type", marks.input);`
    }],
    fails: ["performed.slow-connection"]
  }
] satisfies ReadonlyArray<Break>
