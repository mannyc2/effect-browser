import type { Break } from "../break.ts"

const actions = "browser/src/internal/input/actions.ts"
const edit = "browser/src/internal/input/edit.inpage.ts"
const guard = "browser/src/internal/input/guard.inpage.ts"
const names = "browser/src/internal/reading/names.inpage.ts"
const navigation = "browser/src/internal/page/navigation.ts"
const perform = "browser/src/internal/input/perform.ts"
const settle = "browser/src/internal/input/settle.ts"
const style = "browser/src/InputStyle.ts"
const targets = "browser/src/internal/input/targets.inpage.ts"

export default [
  {
    name: "a list keeps its choice",
    edits: [{ file: edit, from: "for (const option of options) option.selected = chosen.includes(option);", to: "" }],
    fails: ["input.form"]
  },
  {
    name: "an act doesn't tell what it was done to",
    edits: [{
      file: perform,
      from: "on: (subject: Named, to?: Named) => Ref.set(acted, actedOn(subject, to)),",
      to: "on: () => Effect.void,"
    }],
    fails: ["input.told-what-was-acted-on"]
  },
  {
    name: "a drag lets go where it began",
    edits: [
      { file: actions, from: `yield* moveTo("drag", marks, end.point, end.cursor, "drag");`, to: "" },
      { file: actions, from: `buttonAt("mouseReleased", end.point)`, to: `buttonAt("mouseReleased", start.point)` }
    ],
    fails: ["input.slider"]
  },
  {
    name: "typing doesn't follow a field put in place of the pressed one",
    edits: [{ file: edit, from: "(follow === null ? undefined : replacement(follow))", to: "undefined" }],
    fails: ["input.replaced-field"]
  },
  {
    name: "typing follows the cursor into any field",
    edits: [{ file: edit, from: "nameOf(active, roleOf(active)) === name", to: "true" }],
    fails: ["input.replaced-by-another-field", "input.replaced-by-another-field-unseen"]
  },
  {
    name: "a password follows into a plain field",
    edits: [{
      file: actions,
      from: "approval === undefined && !secret && target.name",
      to: "approval === undefined && target.name"
    }],
    fails: ["input.replaced-secret-field", "input.replaced-secret-field-unseen"]
  },
  {
    name: "text is typed wherever the cursor is",
    edits: [{
      file: guard,
      from: `: activationTarget(element) !== undefined ||
            isSelect(element) ||
            activatingRoles.has(roleOf(element) ?? "")`,
      to: ": false"
    }],
    fails: ["input.type-would-press"]
  },
  {
    name: "text needs a field",
    edits: [{ file: guard, from: ": activationTarget(element) !== undefined ||", to: ": true ||" }],
    fails: ["input.keys-without-a-field"]
  },
  {
    name: "a text is put in at once, with no keys",
    edits: [{ file: style, from: `guarded && text !== ""`, to: `text !== ""` }],
    fails: ["input.type-real-keys", "input.field-that-listens", "input.code-in-boxes", "input.field-that-filters"]
  },
  {
    name: "what no key makes is left out",
    edits: [{ file: style, from: `? [{ afterMillis: 0, phase: "insert", key }]`, to: "? []" }],
    fails: ["input.type-any-text"]
  },
  {
    name: "a line break is typed as Enter",
    edits: [{
      file: "browser/src/internal/input/keyboard.ts",
      from: `if (event.phase === "insert") {`,
      to: `if (event.key === "\\n") return yield* keyStroke("type", run, ["Enter"]);
        if (event.phase === "insert") {`
    }],
    fails: ["input.newline-does-not-send"]
  },
  {
    name: "a text put in at once is cut",
    edits: [{
      file: style,
      from: `? [{ afterMillis: 0, phase: "insert", key: text }]`,
      to: `? [{ afterMillis: 0, phase: "insert", key: text.slice(0, 1000) }]`
    }],
    fails: ["input.long-text"]
  },
  {
    name: "typing goes on in the next page",
    edits: [{ file: actions, from: `if (event.phase !== "up") yield* sameDocument("type", since);`, to: "" }],
    fails: ["input.typing-ends-with-the-page"]
  },
  {
    name: "a repeated key goes on in the next page",
    edits: [{ file: actions, from: `yield* sameDocument("press", since);`, to: "" }],
    fails: ["input.keys-stop-at-the-next-page"]
  },
  {
    name: "a key goes wherever the cursor is",
    edits: [{
      file: edit,
      from: `if (isHtml(element)) element.focus();

    return activeElement() === element`,
      to: "return element !== null"
    }],
    fails: ["input.press-on-an-element"]
  },
  {
    name: "a press waits until the page is still",
    edits: [
      { file: settle, from: "Duration.seconds(5)", to: "Duration.seconds(60)" },
      {
        file: "browser/src/internal/reading/ready.inpage.ts",
        from: "setTimeout(resolve, 0);",
        to: `let quiet = setTimeout(resolve, 100);
    new MutationObserver(() => { clearTimeout(quiet); quiet = setTimeout(resolve, 100); })
      .observe(document, { subtree: true, childList: true, characterData: true });`
      }
    ],
    fails: ["input.keys-of-a-live-page"]
  },
  {
    name: "a secret goes into any field",
    edits: [{ file: edit, from: "(secret && !isSecret(element)", to: "(false" }],
    fails: ["input.secret-field-only"]
  },
  {
    name: "a typed password is told",
    edits: [{ file: actions, from: "if (!secret) yield* marks.reveal;", to: "yield* marks.reveal;" }],
    fails: ["input.secret-not-told"]
  },
  {
    name: "a point is clicked a bit beside",
    edits: [{ file: targets, from: "details(control, hit, x, y)", to: "details(control, hit, x + 45, y + 45)" }],
    fails: ["input.canvas", "input.scaled-frame"]
  },
  {
    name: "a point outside is moved to the edge",
    edits: [{
      file: targets,
      from: "return { error: \"outside\", detail: `(${x}, ${y}) is outside the viewport` };",
      to:
        "return point({ x: Math.max(0, Math.min(window.innerWidth - 1, x)), y: Math.max(0, Math.min(window.innerHeight - 1, y)) });"
    }],
    fails: ["input.point-outside", "input.ends-outside"]
  },
  {
    name: "any number will do",
    edits: [{
      file: "browser/src/Action.ts",
      from: "Schema.optional(Schema.Finite)",
      to: "Schema.optional(Schema.Number)"
    }],
    fails: ["input.numbers-that-make-no-sense"]
  },
  {
    name: "an element that is gone stands for the first button there is",
    edits: [{
      file: names,
      from: `element.isConnected && inCurrentDocument(element)
      ? element
      : undefined;`,
      to: `element.isConnected && inCurrentDocument(element)
      ? element
      : (document.querySelector("button") ??
          Array.from(document.querySelectorAll("iframe")).map((frame) => frame.contentDocument?.querySelector("button")).find(Boolean) ??
          undefined);`
    }],
    fails: ["input.old-element", "input.old-element-in-a-frame"]
  },
  {
    name: "a click doesn't wait for the page that it leads to",
    edits: [{ file: actions, from: `yield* settle("click", before);`, to: "" }],
    fails: ["input.click-then-read"]
  },
  {
    name: "a click always waits for another page",
    edits: [
      {
        file: settle,
        from: "while (document() > before.document && parsed < document())",
        to: "while (document() === before.document || parsed < document())"
      },
      { file: settle, from: "Duration.seconds(5)", to: "Duration.seconds(8)" }
    ],
    fails: ["input.click-leads-nowhere"]
  },
  {
    name: "every fifth click is lost",
    edits: [{
      file: actions,
      from: `const button = clickOptions.button ?? "left";`,
      to: `const button = clickOptions.button ?? "left";
          globalThis.portClicks = (globalThis.portClicks ?? 0) + 1;
          if (globalThis.portClicks % 5 === 0) return resolved;`
    }],
    fails: ["input.click-many-times"]
  },
  {
    name: "what is held down stays down when it is interrupted",
    edits: [{
      file: "browser/src/internal/page/replies.ts",
      from: "for (const entry of held.toReversed()) submit(entry.release);",
      to: ""
    }],
    fails: ["input.typing-interrupted", "input.held-key-interrupted", "input.drag-interrupted"]
  },
  {
    name: "a failure never says that the page may have noticed",
    edits: [{ file: perform, from: "sent: Ref.set(sent, true).pipe(Effect.andThen(touch)),", to: "sent: touch," }],
    fails: ["input.lost-in-the-middle"]
  },
  {
    name: "going back waits for the page itself",
    edits: [{
      file: navigation,
      from: "const onNavigation = () => {",
      to: "const onNavigation = (frame) => {\n        if (frame.parentFrame() !== null) return;"
    }],
    fails: ["input.back-in-a-frame"]
  },
  {
    name: "going back goes to the beginning",
    edits: [{
      file: navigation,
      from: `const previous = before.entries[before.currentIndex - 1];

      if (current === undefined`,
      to: `const previous = before.currentIndex === 0 ? undefined : before.entries[0];

      if (current === undefined`
    }],
    fails: ["input.back-within-a-page"]
  },
  {
    name: "going back from the beginning does nothing",
    edits: [{
      file: navigation,
      from: "if (current === undefined || previous === undefined) return yield* noPrevious;",
      to: "if (current === undefined || previous === undefined) return;"
    }],
    fails: ["input.nothing-to-go-back-to"]
  },
  {
    name: "a page that doesn't load is no failure",
    edits: [{
      file: navigation,
      from: "native(name, run).pipe(Effect.onError(() => page.stopLoading))",
      to: "native(name, run).pipe(Effect.ignore)"
    }],
    fails: ["input.goto-refused"]
  },
  {
    name: "a click doesn't wait to know of the tab it opened",
    edits: [{ file: settle, from: "Effect.andThen(page.openings.settle(before.openings)),", to: "" }],
    fails: ["input.opens-a-busy-tab"]
  },
  {
    name: "a field is judged before it has the cursor",
    edits: [{ file: actions, from: "secret ||= focused.secret;", to: "" }],
    fails: ["input.secret-once-focused"]
  },
  {
    name: "a space is typed wherever the cursor is by then",
    edits: [{
      file: actions,
      from: String.raw`if (event.phase === "down" && /\s/u.test(event.key)) yield* focusHeld;`,
      to: ""
    }],
    fails: ["input.cursor-moves-while-typing"]
  },
  {
    name: "a click waits only for the beginning of the next page",
    edits: [{
      file: settle,
      from: "while (document() > before.document && parsed < document())",
      to: "while (false)"
    }],
    fails: ["input.click-then-read-whole"]
  },
  {
    name: "what is around a button covers it",
    edits: [{ file: targets, from: "within(element, hit) || within(hit, element)", to: "within(element, hit)" }],
    fails: ["input.button-in-option"]
  },
  {
    name: "an approval is for the very address",
    edits: [{
      file: guard,
      from: "return hash === -1 || /^#[/!]/.test(url.slice(hash)) ? url : url.slice(0, hash);",
      to: `return hash < -1 ? "" : url;`
    }],
    fails: ["input.scroll-spy"]
  },
  {
    name: "back is done once the address is another",
    edits: [{
      file: navigation,
      from: "latest.entries[latest.currentIndex]?.id !== current.id,",
      to: "latest.entries[latest.currentIndex]?.url !== current.url,"
    }],
    fails: ["input.back-same-address"]
  },
  {
    name: "a choice that isn't there clears the list",
    edits: [{ file: edit, from: "if (chosen.length === 0)", to: "if (chosen.length < 0)" }],
    fails: ["input.select-what-isnt-there"]
  }
] satisfies ReadonlyArray<Break>
