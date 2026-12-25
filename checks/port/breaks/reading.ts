import type { Break } from "../break.ts"

const read = "browser/src/internal/reading/"
const one = (name: string, file: string, from: string, to: string, ...fails: ReadonlyArray<string>): Break => ({
  name,
  edits: [{ file, from, to }],
  fails: fails.map((id) => `reading.${id}`)
})

export default [
  one(
    "nothing is ever found",
    "browser/src/Snapshot.ts",
    "functionsOf(page).find(query)",
    `functionsOf(page).find({ role: "nothing" })`,
    "outline-controls",
    "long-page",
    "huge-page",
    "hover-and-scroll",
    "structure"
  ),
  one(
    "no labels by reference",
    `${read}names.inpage.ts`,
    "if (labelledBy !== null) {",
    `if (labelledBy === "") {`,
    "name-by-reference",
    "name-by-reference-in-hidden",
    "name-by-reference-in-frame"
  ),
  one(
    "labels name nothing",
    `${read}names.inpage.ts`,
    `if (clean(labels) !== "") return clean(labels);`,
    "",
    "name-by-hidden-label",
    "name-by-same-id"
  ),
  one(
    "names keep the source's spacing",
    `${read}names.inpage.ts`,
    `const text = (value ?? "").replace(/\\s+/g, " ").trim();`,
    `const text = value ?? "";`,
    "name-spacing"
  ),
  one(
    "text as in the source",
    `${read}names.inpage.ts`,
    `isHtml(element) ? element.innerText : (element.textContent ?? "")`,
    `element.textContent ?? ""`,
    "name-as-shown"
  ),
  one(
    "text with a space after each element",
    `${read}names.inpage.ts`,
    `isHtml(element) ? element.innerText : (element.textContent ?? "")`,
    `Array.from(element.childNodes, (one) => one.textContent ?? "").join(" ")`,
    "name-over-elements"
  ),
  one(
    "a pattern keeps its place",
    "browser/src/internal/matching.ts",
    `const found = new RegExp(wanted.source, wanted.flags.replace(/[gy]/g, ""));`,
    `const found = new RegExp(wanted.source, wanted.flags);`,
    "name-pattern"
  ),
  one(
    "every element around a text",
    `${read}subjects.inpage.ts`,
    "if (entry !== undefined && !(byText && closed.inside))",
    "if (entry !== undefined)",
    "text-smallest"
  ),
  one(
    "near is everywhere",
    "browser/src/internal/matching.ts",
    "` ${normalize(text)} `.includes(` ${normalize(value)} `)",
    `text !== "" || value !== ""`,
    "row"
  ),
  one(
    "spanned cells count as one",
    `${read}context.inpage.ts`,
    "let left = cells.slice(0, index).reduce((sum, other) => sum + span(other), 0);",
    "let left = index;",
    "row-and-column"
  ),
  one(
    "no states",
    `${read}controls.inpage.ts`,
    "value === true ? [name] : []",
    `name === "none" && value === true ? [name] : []`,
    "disabled",
    "outline-ticks"
  ),
  {
    name: "a secret goes into any field, and is told",
    edits: [
      { file: "browser/src/internal/input/edit.inpage.ts", from: "(secret && !isSecret(element)", to: "(false" },
      {
        file: "browser/src/internal/input/actions.ts",
        from: "if (!secret) yield* marks.reveal;",
        to: "yield* marks.reveal;"
      }
    ],
    fails: ["reading.secret-typed"]
  },
  {
    name: "transparent shows",
    edits: [
      {
        file: `${read}walk.inpage.ts`,
        from: "element.checkVisibility({ opacityProperty: true, visibilityProperty: true })",
        to: "element.checkVisibility({ visibilityProperty: true })"
      },
      {
        file: `${read}walk.inpage.ts`,
        from: `        style.opacity === "0" ||\n        element.getAttribute("aria-hidden") === "true"`,
        to: `        element.getAttribute("aria-hidden") === "true"`
      }
    ],
    fails: ["reading.transparent-left-out"]
  },
  {
    name: "aria-hidden shows",
    edits: [
      {
        file: `${read}walk.inpage.ts`,
        from: `if (element.closest("[aria-hidden=true]") !== null) return false;`,
        to: ""
      },
      {
        file: `${read}walk.inpage.ts`,
        from: `        style.opacity === "0" ||\n        element.getAttribute("aria-hidden") === "true"`,
        to: `        style.opacity === "0"`
      }
    ],
    fails: ["reading.hidden-left-out"]
  },
  one(
    "closed parts show",
    `${read}walk.inpage.ts`,
    "if (element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return true;",
    `if (getComputedStyle(element).display !== "contents") return getComputedStyle(element).visibility === "visible";`,
    "closed-details"
  ),
  one(
    "nothing shows in what doesn't",
    `${read}walk.inpage.ts`,
    "for (const child of Array.from(element.children)) one(child, outer, dx, dy);",
    "",
    "shown-through-wrappers"
  ),
  one(
    "the outline is always of the whole page",
    `${read}outline.inpage.ts`,
    "    const width = window.innerWidth;\n    const height = window.innerHeight;\n    const query",
    "    request = { ...request, full: true };\n    const width = window.innerWidth;\n    const height = window.innerHeight;\n    const query",
    "outline-in-view"
  ),
  one(
    "no part of the page",
    `${read}outline.inpage.ts`,
    "request.within === null ? [null]",
    `request.within !== "none" ? [null]`,
    "outline-part"
  ),
  one("nothing is cut", `${read}text.inpage.ts`, "if (lines.length <= max)", "if (lines.length >= 0)", "outline-cut"),
  one(
    "nothing inside a control",
    `${read}outline.inpage.ts`,
    "return { depth: depth + 1, insidePointer: true, controls: true };",
    "return undefined;",
    "outline-nested"
  ),
  one(
    "a label is always a control's",
    `${read}outline.inpage.ts`,
    "return label !== null && label.control !== null;",
    "return label !== null;",
    "outline-loose-label"
  ),
  one(
    "no addresses",
    `${read}outline.inpage.ts`,
    `if (element.tagName !== "A") return "";`,
    `if (element.tagName !== "none") return "";`,
    "outline-links"
  ),
  {
    name: "only roles make a control",
    edits: [
      { file: `${read}walk.inpage.ts`, from: `element.hasAttribute("onclick")`, to: "false" },
      {
        file: `${read}subjects.inpage.ts`,
        from: `(style.cursor === "pointer" && !insidePointer`,
        to: `(style.cursor === "none" && !insidePointer`
      }
    ],
    fails: ["reading.outline-clickable"]
  },
  one("canvases go unsaid", `${read}names.inpage.ts`, `if (tag === "CANVAS") return "canvas";`, "", "outline-canvas"),
  one(
    "a list is a box",
    `${read}names.inpage.ts`,
    `element.multiple ? "listbox" : "combobox"`,
    `"combobox"`,
    "several-choices"
  ),
  one(
    "no field is secret",
    `${read}names.inpage.ts`,
    "return secrets.has(element);",
    "return false;",
    "secret-editable",
    "secret-editable-unnamed",
    "secret-revealed",
    "guard-secret"
  ),
  one(
    "choices are part of a label",
    `${read}names.inpage.ts`,
    `!valueRoles.has(roleOf(child) ?? "")`,
    `roleOf(child) !== "none"`,
    "custom-select"
  ),
  one(
    "links are no part of a label",
    `${read}names.inpage.ts`,
    `!["SELECT", "TEXTAREA", "INPUT", "SCRIPT", "STYLE"].includes`,
    `!["A", "SELECT", "TEXTAREA", "INPUT", "SCRIPT", "STYLE"].includes`,
    "label-with-link"
  ),
  one(
    "pictures name nothing",
    `${read}names.inpage.ts`,
    `element.querySelector("[title],img[alt],svg title")`,
    `element.querySelector("none")`,
    "name-of-picture"
  ),
  one(
    "no labels for the machine",
    `${read}names.inpage.ts`,
    `if (label !== null && clean(label) !== "") return clean(label);`,
    "",
    "guard-names"
  ),
  one(
    "no shadow roots",
    `${read}walk.inpage.ts`,
    "if (element.shadowRoot !== null) children(element.shadowRoot, inner, dx, dy);",
    "",
    "shadow-and-frame"
  ),
  one(
    "a point is what is painted there",
    `${read}walk.inpage.ts`,
    "if (acts(element, roleOf(element))) return element;",
    "if (element !== null) return element;",
    "point-in-link"
  ),
  one(
    "nothing covers a frame",
    "browser/src/internal/input/targets.inpage.ts",
    "return { error: \"covered\", detail: `${ref} is covered by ${describe(hit)}` };",
    "",
    "frame-covered-and-far"
  ),
  one(
    "other sites' frames go unsaid",
    `${read}outline.inpage.ts`,
    "- (another site's frame: use a screenshot and coordinates)",
    "- (nothing)",
    "other-site-frame"
  ),
  one(
    "a ref is any element",
    `${read}names.inpage.ts`,
    "return element !== undefined && element.isConnected && inCurrentDocument(element)\n      ? element\n      : undefined;",
    `return element !== undefined && element.isConnected && inCurrentDocument(element)\n      ? element\n      : (document.querySelector("button") ?? undefined);`,
    "found-then-gone"
  ),
  one(
    "waits end with the document",
    `${read}reading.ts`,
    "while: (error) => contextGone(error) && now() < deadline,",
    "while: () => false,",
    "wait-through-documents",
    "wait-gives-up"
  ),
  one(
    "waits look once",
    `${read}reading.ts`,
    `scriptCall("until", request, want, Math.max(0, deadline - now()))`,
    `scriptCall("until", request, want, 0)`,
    "wait-for-change",
    "wait-without-body"
  ),
  one("cells run together", `${read}text.inpage.ts`, `if (display === "table-cell") line += "\\t";`, "", "text-lines"),
  {
    name: "choices are text",
    edits: [
      {
        file: `${read}text.inpage.ts`,
        from: "return Array.from(element.selectedOptions, (option) => option.text)",
        to: "return Array.from(element.options, (option) => option.text)"
      },
      {
        file: `${read}text.inpage.ts`,
        from: `return unmask && !isSecret(element) ? value : "••••";`,
        to: "return isSecret(element) ? unmask + value : value;"
      }
    ],
    fails: ["reading.text-choices"]
  },
  one(
    "text is always the page's",
    `${read}text.inpage.ts`,
    "request.ref === null ? null : lookup(request.ref)",
    `request.ref === null || request.ref !== "" ? null : lookup(request.ref)`,
    "text-of-one"
  ),
  one(
    "a form's address for all in it",
    "browser/src/internal/input/guard.inpage.ts",
    "const destination = sends ? formDestination : activation ? metadata.href : undefined;",
    "const destination = form !== null ? form.action : activation ? metadata.href : undefined;",
    "guard-leads",
    "guard-leads-odd"
  ),
  one(
    "nowhere to send a form",
    "browser/src/internal/input/guard.inpage.ts",
    "const destination = sends ? formDestination : activation ? metadata.href : undefined;",
    "const destination = activation ? metadata.href : undefined;",
    "guard-enter",
    "guard-leads-back"
  ),
  one(
    "ready without content",
    `${read}ready.inpage.ts`,
    `if (!content()) waiting.push("content");`,
    "",
    "ready-late-content",
    "ready-loading-screen"
  ),
  one(
    "ready while busy",
    `${read}ready.inpage.ts`,
    `.length > 0) waiting.push("busy");`,
    `.length < 0) waiting.push("busy");`,
    "ready-slow-request",
    "ready-on-last-page"
  ),
  one(
    "ready in mid animation",
    `${read}ready.inpage.ts`,
    `(animation.playState === "running" ||`,
    `(animation.playState === "finished" ||`,
    "ready-entrance"
  ),
  one(
    "never ready beside an endless animation",
    `${read}ready.inpage.ts`,
    "Number.isFinite(effect.getComputedTiming().endTime)",
    "effect.getComputedTiming().endTime > 0",
    "ready-endless"
  ),
  one(
    "the picture is always still",
    "browser/src/timeline/Stillness.ts",
    "    yield* quiet(quietMillis);\n",
    "    if (quietMillis < 0) yield* quiet(quietMillis);\n",
    "still-after-spin",
    "still-flash",
    "still-beside-screenshots",
    "still-on-stalled-connection",
    "still-idle-art",
    "still-page-closes"
  ),
  one(
    "a part of a picture is no link",
    "browser/src/internal/input/targets.inpage.ts",
    `element.localName === "a" || element.localName === "area"`,
    `element.localName === "a"`,
    "guard-image-map"
  ),
  one(
    "Enter sends a form only from a field for text",
    "browser/src/internal/input/guard.inpage.ts",
    `!["button", "reset", "submit", "image", "file", "color", "hidden"].includes(control.type) &&`,
    `!["button", "reset", "submit", "image", "file", "color", "hidden", "checkbox", "radio", "range"].includes(control.type) &&`,
    "guard-enter-odd"
  ),
  {
    name: "a guard isn't told what is around a button",
    edits: [{
      file: "browser/src/internal/input/evidence.inpage.ts",
      from: `...(dialogName === "" ? {} : { dialog: dialogName }),`,
      to: ""
    }, {
      file: "browser/src/internal/input/evidence.inpage.ts",
      from: `...(nearby === "" ? {} : { nearby }),`,
      to: ""
    }],
    fails: ["reading.guard-where"]
  }
] satisfies ReadonlyArray<Break>
