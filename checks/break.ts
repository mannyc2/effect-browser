/**
 * Breaks one behaviour at a time in a copy of the library, and says which tests notice. A break that no test notices is a
 * behaviour that could go away unseen. `bun checks/break.ts [part of a name…]` does only some, and `PART=1/3` the first of
 * three parts, as CI does on three computers at once.
 */
import { $ } from "bun"
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { availableParallelism, tmpdir } from "node:os"
import { basename, join } from "node:path"
import { breaks as inCdp } from "../packages/cdp/checks/breaks.ts"

type Break = readonly [what: string, file: string, from: string, to: string]
const inBrowser: ReadonlyArray<Break> = [
  // Turns
  [
    "acts don't take turns",
    "internal/page/turns.ts",
    "return isLet(turn, now) && !Array.some(others, isInTheWay)",
    "return true"
  ],
  ["acts come in any order", "internal/page/turns.ts", " && a.nth < b.nth", " && a.nth > b.nth"],
  ["a read doesn't wait for acts", "internal/page/turns.ts", "&& turn.nth < before &&", "&& false &&"],
  [
    "a read waits for a person",
    "internal/page/turns.ts",
    ": isLet(turn, now))",
    ": true)"
  ],
  ["pauseUntil stops nothing", "internal/page/turns.ts", "holders: Array.append(holders, holder)", "holders"],
  ["a person's own acts wait too", "internal/page/turns.ts", " || isAmong(Array.take(holders, 1), turn.own)", ""],
  [
    "a pause doesn't wait for the act under way",
    "internal/page/turns.ts",
    "holders[0] === holder && Array.isReadonlyArrayEmpty(underWay)",
    "holders[0] === holder"
  ],
  [
    "a pause waits for itself",
    "internal/page/turns.ts",
    "if (isAmong(Array.take((yield*",
    "if (false && isAmong(Array.take((yield*"
  ],
  ["a guard's pause waits for its own act", "internal/page/turns.ts", "turn.isBeingDone || !own", "true || !own"],
  [
    "an act doesn't wait for a person whom its guard gave up on",
    "internal/page/turns.ts",
    "          yield* begin(turn)\n",
    ""
  ],
  [
    "a question about an act waits for the act",
    "internal/page/turns.ts",
    "turn.own = new Set(Array.filter(yield* Own, (one) => one !== turn))",
    ""
  ],
  [
    "guards that act on each other's pages wait for ever",
    "internal/page/turns.ts",
    "turn.rank === 0 || !isWaiting(other, now)",
    "true"
  ],
  [
    "guards that read each other's pages wait for ever",
    "internal/page/turns.ts",
    "(isGuards ? turn.isBeingDone : isLet(turn, now))",
    "isLet(turn, now)"
  ],
  [
    "what a guard does overlaps",
    "internal/page/turns.ts",
    "other !== turn && other.page",
    "turn.rank < 2 && other.page"
  ],
  [
    "a guard that judges twice waits for itself",
    "internal/page/turns.ts",
    "Effect.ensuring(setBeingDone(false))",
    "Effect.ensuring(setBeingDone(true))"
  ],
  // Guards
  ["guards run outside in", "internal/page/performing.ts", "yield* Hooks", "Array.reverse(yield* Hooks)"],
  ["a guard sees its own acts", "internal/page/performing.ts", "Array.drop(hooks, i + 1)", "hooks"],
  ["a refusal is ignored", "Act.ts", `passes === false ? refuse("A guard said no.") : perform`, "perform"],
  ["a guard's failure loses its words", "Act.ts", "refuse(why(cause))", `refuse("no")`],
  ["a refusal doesn't name its act", "Act.ts", "          Effect.mapError(named(act)),\n", ""],
  // Secrets
  [
    "a secret encodes as it is",
    "internal/page/actTypes.ts",
    `Redacted.isRedacted(text) ? "<redacted>" : text`,
    "Redacted.isRedacted(text) ? `${Redacted.value(text)}` : text"
  ],
  [
    "a secret shows in words",
    "Act.ts",
    `Redacted.isRedacted(text) ? "<redacted>" : quoted(text)`,
    "Redacted.isRedacted(text) ? `${Redacted.value(text)}` : quoted(text)"
  ],
  ["a password shows", "internal/document/facts.ts", "isSecret(e) ?", "e.id ?"],
  ["what is written in a secret editor shows", "internal/document/mirror.ts", " || isEditor(e) && isSecret(e)", ""],
  ["a code's name isn't known", "internal/page/addresses.ts", "/^otp|[^a-z]otp|O[Tt][Pp]/.test(name)", "false"],
  // Outlines
  ["transparent words show", "internal/document/mirror.ts", ` || style.opacity === "0" && !isAhead(node))`, ")"],
  ["what is folded shows", "internal/document/mirror.ts", `if (is(e, "details") && !e.open)`, "if (false)"],
  ["a hidden label names nothing", "internal/document/facts.ts", ": unseenName(e)", ": undefined"],
  [
    "the hidden part of a name is lost",
    "internal/document/facts.ts",
    "!naming.some(isHidden)",
    "!naming.every(isHidden)"
  ],
  ["a transparent label names nothing", "internal/document/facts.ts", `|| styleOf(node).opacity === "0")`, ")"],
  [
    "what a group turns off looks alive",
    "internal/document/facts.ts",
    "(isOff || e.matches(\":disabled\"))",
    "e.hasAttribute(\"disabled\")"
  ],
  ["what opens more isn't a control", "internal/document/facts.ts", ` || is(e, "summary") ?`, " ?"],
  [
    "controls in a control are lost",
    "internal/page/words.ts",
    `if (node.role !== "listbox") return Array.forEach(controlsIn(node), visit)`,
    `if (node.role !== "listbox") return`
  ],
  ["a password shows once the page shows it", "internal/document/parts.ts", ") secrets.add(e)", ") return true"],
  [
    "a password written as a plain text shows",
    "internal/page/performing.ts",
    "isSecret === true && Predicate.isString(text) ? Redacted.make(text) : text",
    "isSecret === true ? text : text"
  ],
  [
    "an address shows its secrets",
    "internal/page/addresses.ts",
    "return value !== \"\" && (",
    "return name === \"\" && ("
  ],
  [
    "an address encodes with its secrets",
    "internal/page/addresses.ts",
    "leavingOut(withoutSecrets)",
    "leavingOut(identity)"
  ],
  // Harm
  [
    "an act goes on though what it was for has changed",
    "internal/page/performing.ts",
    "(now) => isSame(act, now),",
    "() => true,"
  ],
  [
    "a price that is higher is the same one",
    "internal/page/approval.ts",
    "Math.max(was, now) / 100",
    "Math.max(was, now)"
  ],
  ["the next number is the same one", "internal/page/approval.ts", "|\\d[\\d.,]*[.,]\\d+|", "|\\d[\\d.,]*|"],
  ["a longer number is the same one", "internal/page/approval.ts", ` && !/\\d/.test(between)`, ""],
  [
    "another row's button is the same one",
    "internal/page/approval.ts",
    "isNamed(was.ref === now.ref)",
    "isNamed(was.role === now.role)"
  ],
  [
    "what has changed isn't judged again",
    "internal/page/performing.ts",
    "first.another === undefined",
    "first.act !== undefined"
  ],
  ["a form's address holds the place on the page", "internal/document/facts.ts", `.replace(/#.*$/s, "")`, ""],
  [
    "a guard hears of an icon only",
    "internal/page/tree.ts",
    "elementAt(pressedBy(root, path), how)",
    "elementAt(path, how)"
  ],
  ["a guard hears of no form", "internal/document/facts.ts", "{} : { leadsTo: to }", "{} : {}"],
  [
    "Enter in a field seems to lead nowhere",
    "internal/page/tree.ts",
    "isEnter && node.props.enterLeadsTo",
    "undefined"
  ],
  [
    "a button that is off, or for a dialog, seems to send its form",
    "internal/document/facts.ts",
    "if (/^dialog$/i.test(",
    "if (/^never$/i.test("
  ],
  ["a price that moves stops an act", "internal/page/approval.ts", "String.replace(now, amount, \"\")]", "now]"],
  [
    "a space presses the control that has the cursor",
    "internal/testing/input.ts",
    `/[ \\n]/.test(written(text)) ?`,
    "text === \"\" ?"
  ],
  ["a model opens the computer's files", "internal/tools/handlers.ts", "isWeb(url)\n        ?", "url\n        ?"],
  [
    "a model without a tab stays without one",
    "internal/tools/handlers.ts",
    "onNone: () => another,",
    "onNone: () => Effect.succeed(now),"
  ],
  [
    "a slow server is a page that hangs",
    "internal/tools/handlers.ts",
    `if (Option.isSome(yield* Effect.timeoutOption(answers, "3 seconds"))) yield* hangs`,
    ""
  ],
  ["a box that a person answers is a page that hangs", "internal/tools/handlers.ts", " && !asks", ""],
  [
    "a model waits for ever for a picture",
    "internal/tools/handlers.ts",
    "answered(page.screenshot(shown, 1))",
    "page.screenshot(shown, 1)"
  ],
  ["a model can't read on", "internal/tools/handlers.ts", "String.slice(whole, from)", "whole"],
  ["a search shows a whole file", "internal/tools/handlers.ts", "line.length <= 1000 ?", "true ?"],
  [
    "a model reads first what went",
    "internal/tools/difference.ts",
    "const lines = [\n",
    "const lines = [\n    ...went,\n"
  ],
  [
    "what follows a model ends with its tab",
    "internal/tools/following.ts",
    "isGone, () => Stream.never",
    "() => false, () => Stream.never"
  ],
  // Input
  ["an unknown key is typed", "internal/page/keys.ts", "(key) => !isKnown(key)", "() => false"],
  ["a text field can be ticked", "Page.ts", "const now = node.props.checked", "const now = HtmlLocator.checked(node)"],
  [
    "a box that a page keeps as it was is ticked",
    "Page.ts",
    `if (Option.isNone(turned)) return yield* new`,
    `if (false) return yield* new`
  ],
  ["a radio button is cleared", "Page.ts", ` || node.role === "radio" && !on`, ""],
  ["a label from outside of a row is lost", "Locator.ts", "if (isOurs(root)) return", "if (false) return"],
  ["a name from outside of a row is lost", "Locator.ts", "isOurs(root) ? Array", "false ? Array"],
  ["a read waits for an element that is gone", "Page.ts", "isLocator(target) ? Duration", "target ? Duration"],
  ["of two matches the first is taken", "internal/page/find.ts", "Array.isArrayNonEmpty(others)", "others.length < 0"],
  ["a disabled field is filled", "internal/document/reach.ts", `? "disabled" : undefined`, "? undefined : undefined"],
  [
    "short names lose the bundler's wrapper",
    "internal/page/source.ts",
    ".exec(source)?.[1] ??",
    ".exec(\"\")?.[1] ??"
  ],
  [
    "a closed list shows every choice in a test",
    "internal/document/facts.ts",
    "!(e.multiple || e.size > 1)",
    "!e.multiple && e.size <= 1"
  ],
  // Forms, links and keys in a test's browser
  [
    "a form goes without the button's own words",
    "internal/document/pretend.ts",
    "isButton ? e !== by :",
    "isButton ? true :"
  ],
  ["a button's own address is ignored", "internal/document/facts.ts", "by?.getAttribute(`form${what}`) ?? ", ""],
  [
    "Enter sends a form of two texts",
    "internal/document/facts.ts",
    ".length === 1 ? { form }",
    ".length > 0 ? { form }"
  ],
  [
    "Enter passes by a button that is off",
    "internal/document/facts.ts",
    "isWritten(e) ? senders[0] : senders.find(isOn)",
    "senders.find(isOn)"
  ],
  [
    "a group turns off no button in it",
    "internal/document/facts.ts",
    ` || !e.closest("fieldset[disabled]")`,
    " || true"
  ],
  [
    "a form is posted without what it holds",
    "internal/testing/visits.ts",
    "postDataEntries: [{ bytes: Base64.encode(body) }]",
    "postDataEntries: []"
  ],
  [
    "a redirect is an empty page in a test",
    "internal/testing/visits.ts",
    "answer.status >= 300",
    "answer.status >= 400"
  ],
  [
    "a script in a test's page gets past the rules",
    "internal/testing/network.ts",
    "yield* rules.answerTo(asked)",
    `asked.resourceType === "Fetch" ? undefined : yield* rules.answerTo(asked)`
  ],
  ["each reading by a script is a change in a test", "internal/testing/tab.ts", " || !isNews(now) ?", " ?"],
  ["a test waits for what isn't there", "TestBrowser.ts", "      Context.add(Patience, 0),\n", ""],
  ["a link within the page loads it anew", "internal/testing/visits.ts", "if (isWithin && ", "if (false && "],
  ["a script's click on a link leads nowhere", "internal/testing/tab.ts", "Effect.tap(follow)", "Effect.tap(look)"],
  [
    "a closed tab can still be used",
    "internal/testing/tab.ts",
    `SubscriptionRef.set(shown, new PageGone({ because: "closed" }))`,
    "Effect.void"
  ],
  [
    "Backspace erases nothing",
    "internal/document/keyboard.ts",
    `if (key === "Backspace") return put(e, before, cursor.to, "")`,
    `if (key === "Backspace") return`
  ],
  ["Tab leaves the cursor where it is", "internal/document/keyboard.ts", "focus(next)", "focus(now)"],
  ["Tab comes to what is off", "internal/document/keyboard.ts", "!isOn(e) || ", ""],
  ["a space presses a link", "internal/document/keyboard.ts", `text === " " && (isButton || isBox)`, `text === " "`],
  ["what can't be pasted is no failure", "internal/document/keyboard.ts", "commands.length > 0 || ", ""],
  // Tabs
  [
    "a new tab isn't set up",
    "internal/testing/tab.ts",
    "for (const setup of setups) yield*",
    "for (const setup of [...setups].slice(1)) yield*"
  ],
  [
    "the first tab isn't set up",
    "TestBrowser.ts",
    "Effect.forEach(Array.fromIterable(tabs), setup,",
    "Effect.forEach(Array.empty<Tab>(), setup,"
  ],
  ["a failed setup is ignored", "Browser.ts", "Effect.andThen(FiberSet.join(setups), Effect.never)", "Effect.never"],
  ["what a tab tells never ends", "internal/chrome/chrome.ts", "        Effect.ensuring(tab.end),\n", ""],
  ["what a made-up tab tells never ends", "internal/testing/tab.ts", "PubSub.end(events, Exit.void)", "Effect.void"],
  [
    "the tabs that are opened never end",
    "internal/chrome/chrome.ts",
    "    Effect.ensuring(PubSub.end(opened, Exit.void)),\n",
    ""
  ],
  [
    "a crashed tab is still open",
    "internal/chrome/chrome.ts",
    "        Effect.ensuring(Effect.sync(() => tabs.delete(open))),\n",
    ""
  ],
  [
    "a closed tab can't be closed",
    "internal/chrome/tab.ts",
    "Effect.raceFirst(gone, Effect.fail(refused))",
    "Effect.fail(refused)"
  ],
  ["a silent browser holds up every end", "internal/page/ending.ts", `"3 seconds"`, `"3 hours"`],
  [
    "a tab that comes too late stays open",
    "internal/chrome/chrome.ts",
    "Effect.flatMap(Fiber.join(opening), ({ close }) => close)",
    "Fiber.interrupt(opening)"
  ],
  [
    "live pictures end without saying why",
    "internal/chrome/pictures.ts",
    "Stream.catchCauseIf(shared, Cause.hasInterruptsOnly, () => Stream.fromEffectDrain(ended))",
    "shared"
  ],
  [
    "a blank tab can't be read",
    "internal/testing/tab.ts",
    `open("about:blank", "")`,
    `new shared.Window({ url: "about:blank" })`
  ],
  [
    "a command that answers is only told",
    "internal/chrome/session.ts",
    "(?!NetworkConditionsByRule)",
    ""
  ],
  ["cookies are set without waiting", "internal/chrome/session.ts", "|Cookie$", ""],
  [
    "live pictures can't be given up",
    "internal/chrome/pictures.ts",
    "yield* send(Page.startScreencast({ ...jpeg, everyNthFrame: 1 }))",
    "yield* Effect.uninterruptible(send(Page.startScreencast({ ...jpeg, everyNthFrame: 1 })))"
  ],
  [
    "a request goes on when Chrome doesn't take its answer",
    "internal/chrome/requests.ts",
    "cause), refuse(event))",
    "cause), Effect.void)"
  ],
  [
    "a page that hasn't drawn yet has no picture",
    "internal/chrome/pictures.ts",
    "while: isBlank",
    "while: () => false"
  ],
  [
    "a picture is lost with its document",
    "internal/chrome/pictures.ts",
    "Effect.andThen(Effect.suspend(() => taken(quality)))",
    "Effect.andThen(Effect.never)"
  ],
  ["live pictures are on Chrome's clock", "internal/chrome/pictures.ts", "shown + shortest", "shown"],
  [
    "a page is still while nothing comes",
    "internal/chrome/pictures.ts",
    "const after = yield* asked",
    "const after = before"
  ],
  ["what shows between two pictures is missed", "internal/chrome/pictures.ts", " && changedAt < before[0]", ""],
  ["a picture that comes late is a change", "internal/chrome/pictures.ts", "changedAt < before[0]", "changedAt === 0"],
  ["a part that is nowhere has a picture", "Page.ts", "width > 0 && height > 0 && isSomewhere", "true"],
  ["the time goes back with the computer's clock", "internal/page/time.ts", "Math.max(0, last - now)", "0"],
  // Going places
  [
    "a page that refuses to be left has been left",
    "internal/chrome/document.ts",
    `"1 second", orElse: () => Effect.succeed(false)`,
    `"1 second", orElse: () => Effect.succeed(true)`
  ],
  [
    "what only a frame does is waited for",
    "internal/chrome/document.ts",
    " || now.departures === before.departures",
    ""
  ],
  [
    "a page goes on to where nobody waits for it",
    "internal/chrome/document.ts",
    "leaving === undefined ? Effect.void : stop",
    "leaving === undefined ? Effect.void : Effect.void"
  ],
  [
    "a page that hangs can't be left",
    "internal/chrome/leaving.ts",
    "tell(Runtime.terminateExecution())",
    "Effect.void"
  ],
  [
    "a page that waits for an answer hangs",
    "internal/chrome/document.ts",
    "asks ? undefined : url",
    "asks ? url : url"
  ],
  [
    "a page hangs for ever on its way elsewhere",
    "internal/chrome/document.ts",
    "orElse: () => stop",
    "orElse: () => Effect.void"
  ],
  [
    "an input that closed its tab failed",
    "internal/chrome/session.ts",
    "error.unanswered !== undefined",
    "false"
  ],
  // Requests
  [
    "a rule for a site without a slash is never asked",
    "internal/page/requests.ts",
    `String.includes(address, "*") ? address : normal(address)`,
    "address"
  ],
  [
    "a rule for a path is never asked",
    "internal/page/requests.ts",
    `if (String.startsWith(address, "/")) return`,
    "if (false) return"
  ],
  [
    "the outermost rule answers first",
    "internal/page/requests.ts",
    "Array.reverse(rules)",
    "Array.fromIterable(rules)"
  ],
  ["a rule that fails lets a request go on", "Browser.ts", "Effect.logWarning(why, cause), block", "Effect.void, pass"],
  ["a route that isn't there blocks", "Browser.ts", "if (isNoRoute(cause)) return pass", ""],
  [
    "a request goes on when its rule ends without an answer",
    "Browser.ts",
    "if (Cause.hasInterruptsOnly(cause)) return block",
    "if (Cause.hasInterruptsOnly(cause)) return pass"
  ],
  [
    "a request goes on that Chrome held back for a rule that is over",
    "internal/page/requests.ts",
    "if (given === undefined) all = undefined",
    "if (given === undefined) continue"
  ],
  [
    "a rule stays over for good",
    "internal/page/requests.ts",
    "return afterwards(Effect.sync(() => rules.delete(rule)))",
    "return Effect.void"
  ],
  [
    "rules reach only what opens after the first one",
    "internal/chrome/requests.ts",
    "send(Fetch.enable({ patterns: [nowhere] }))",
    "Effect.void"
  ],
  [
    "rules don't reach the tabs that were open before",
    "internal/chrome/requests.ts",
    `if (type !== "page" && type !== "iframe" && type !== "service_worker") return`,
    "return"
  ],
  [
    "a rule that Chrome refuses goes unnoticed",
    "internal/chrome/requests.ts",
    `Effect.mapError(couldnt("hold requests back"))`,
    "Effect.ignore"
  ],
  [
    "a rule lets a request go on whose site wasn't asked",
    "internal/chrome/requests.ts",
    "allowed.add(key)",
    "allowed.delete(key)"
  ],
  [
    "a picked file looks empty",
    "internal/page/requests.ts",
    "if (bytes === undefined) return yield* new NotTold({})",
    "if (bytes === undefined) return new Uint8Array()"
  ],
  [
    "a rule's scope closes before its answer is read",
    "internal/testing/visits.ts",
    `Effect.scoped(Effect.flatMap(answering({ request, resourceType: "Document" }), read))`,
    `Effect.flatMap(Effect.scoped(answering({ request, resourceType: "Document" })), read)`
  ],
  [
    "a field that can only be read is filled",
    "internal/document/reach.ts",
    `if (can === "fill" && is(e, "input", "textarea") && e.readOnly) return "disabled"`,
    ""
  ],
  [
    "typing goes on in a field that can only be read",
    "internal/testing/input.ts",
    `=== "disabled") return input`,
    `=== "never") return input`
  ],
  [
    "an act that came to nothing seems to have reached the page",
    "internal/page/performing.ts",
    "if (isMiss(act, reason)) reachedPage = false",
    ""
  ],
  [
    "a guard doesn't look once more before a press",
    "internal/chrome/mouse.ts",
    "    yield* reached\n    if (at !== undefined) {",
    "    if (at !== undefined) {"
  ],
  ["a press at a point goes to whatever is there", "internal/chrome/mouse.ts", "isAsFound ? false :", "true ? false :"],
  ["shown typing waits for Chrome", "internal/chrome/input.ts", "  concurrency: mostKeys\n", "  concurrency: 1\n"],
  ["a text goes on to the next page", "internal/chrome/input.ts", "isSo ? Effect.void :", "true ? Effect.void :"],
  [
    "a text goes on where its field has gone",
    "internal/chrome/input.ts",
    `if (goes === "gone")`,
    `if (goes === "never")`
  ],
  ["a line break in a field sends the form", "internal/chrome/input.ts", "isField && !isKey(stroke)", "false"],
  [
    "a drag that is given up holds the button",
    "internal/chrome/mouse.ts",
    "ending(Effect.andThen(Effect.ignore(takeOut), letGo))",
    "Effect.void"
  ],
  ["a drag that is given up drops what it holds", "internal/chrome/mouse.ts", "pointer = { x: -1, y: -1 }", ""],
  [
    "an answer that never ends is read for ever",
    "internal/chrome/requests.ts",
    "allowing(response, event), { signal })",
    "allowing(response, event))"
  ],
  // Dialogs, and what else Chrome waits on
  [
    "of two who follow what Chrome waits on, one hears nothing",
    "internal/chrome/session.ts",
    "Effect.map(Cdp.subscribe(event), Stream.fromQueue)",
    "Effect.map(asks.test(event.method) ? Cdp.hold({ ...event, isQuestion: true }) : Cdp.subscribe(event), Stream.fromQueue)"
  ],
  [
    "a dialog in somebody else's tab is answered",
    "internal/chrome/chrome.ts",
    "isShown && !own.has(dialog.page) ? Effect.never : ",
    ""
  ],
  [
    "a dialog that nobody can see is left alone",
    "internal/chrome/chrome.ts",
    "isShown && !own.has(dialog.page)",
    "!own.has(dialog.page)"
  ],
  [
    "a late answer goes to the next dialog",
    "internal/chrome/events.ts",
    "Effect.as(Queue.take(closed), Option.none())",
    "Effect.andThen(Effect.never, Effect.as(Queue.take(closed), Option.none()))"
  ],
  ["OK empties a prompt", "internal/chrome/events.ts", "? defaultPrompt : value", "? undefined : value"],
  [
    "what Chrome waits on is answered before the program can",
    "internal/chrome/session.ts",
    "asks.test(event.method)",
    `asks.test("")`
  ],
  [
    "the answers to redirects are missing",
    "internal/chrome/events.ts",
    "responded(requestId, redirectResponse.status)",
    "Effect.void"
  ],
  [
    "what a page says encodes with its tokens",
    "internal/page/addresses.ts",
    `+)/i), withoutSecrets)`,
    `+)/i), (part) => part)`
  ],
  [
    "what a prompt got encodes as it is",
    "internal/page/addresses.ts",
    `? given : "<redacted>"`,
    "? given : given"
  ],
  [
    "two links followed at once give the same tab",
    "Page.ts",
    "yield* turn.withPermit(Effect.gen(",
    "yield* (Effect.gen("
  ],
  ["rules answer for Chrome's own extensions", "internal/chrome/requests.ts", `"chrome-extension:"`, `"nothing"`],
  // Changes and presentation
  ["changes don't name their act", "internal/page/changes.ts", "lastAct(), unrest", "undefined, unrest"],
  ["a feed is an act's doing", "internal/page/changes.ts", "|| times > 1", ""],
  ["what a page filled in once is never an act's doing", "internal/page/changes.ts", "|| times > 1", "|| times > 0"],
  ["a feed stays one", "internal/page/changes.ts", "if (now - at >= 10_000) unrest.delete(what)", "unrest.has(what)"],
  ["a notice too short to be read is missed", "internal/page/changes.ts", "    ...cameAndWent\n", ""],
  [
    "each drawing of a list is a notice",
    "internal/page/changes.ts",
    "if (isOnlyIn(old, there) && isOnlyIn(there, old)) return []",
    ""
  ],
  ["a moment without a picture ends them all", "Moment.ts", "CommandFailed: isMissing, ", ""],
  ["what a moment had no picture of is forgotten", "Moment.ts", "yield* make(untold)", "yield* make(untold.splice(0))"],
  ["a field's value is lost once it opens", "Change.ts", "isOfState(change) ? state : ref", "ref"],
  [
    "the page is read for what has failed long ago",
    "Change.ts",
    "Effect.onError(effect, () => Fiber.interrupt(watching))",
    "effect"
  ],
  // Walks
  [
    "a walk takes another's element",
    "Walk.ts",
    "was.name === now.name && was.within === now.within",
    "was.name === now.name"
  ],
  ["a walk types wherever the cursor is", "Walk.ts", "isThere && isMeant ?", "isThere ?"],
  ["a walk goes on at another site", "Walk.ts", "siteOf(was.url) === siteOf(now.url)", "was.url !== \"\""],
  [
    "a walk gives a secret to any field",
    "Walk.ts",
    "was.isSecret !== true || now.isSecret === true",
    "was.role !== \"\""
  ],
  ["a walk turns a box that is so already", "Walk.ts", "if (isDone(was, now)) return Effect.void", ""],
  ["a walk leaves what it has done", "Walk.ts", "      done++\n", ""],
  ["a walk writes the word for a secret", "Walk.ts", "return text === cut", `return text === ""`],
  [
    "a walk stays in its first tab",
    "Walk.ts",
    "walk.push({ tab, act, opens: [] })",
    "walk.push({ tab: 0, act, opens: [] })"
  ],
  ["an act doesn't tell the keys that are held", "internal/page/performing.ts", "&& { holding: held }", "&& {}"],
  [
    "perform overrides one's own part",
    "internal/page/unlessSet.ts",
    "Context.getOrUndefined(around, part) === undefined",
    "true"
  ],
  [
    "a tab that ends while it is set up keeps others waiting",
    "internal/chrome/chrome.ts",
    "Effect.ensuring(begin)",
    "Effect.andThen(begin)"
  ],
  // Secrets where they would show
  [
    "a secret goes into a field that anyone can read",
    "internal/document/world.ts",
    `if (secret && isReadable(isField ? e : cursor())) return "readable"`,
    ""
  ],
  [
    "a secret is typed where anyone can read it",
    "internal/chrome/input.ts",
    ` && !(yield* document.ask("conceal"))) return yield* readable`,
    `) yield* document.ask("conceal")`
  ],
  [
    "a secret is typed where anyone can read it in a test",
    "internal/testing/input.ts",
    `!Redacted.isRedacted(text) || ask("conceal")`,
    `ask("conceal") || true`
  ],
  [
    "a line of a secret in an editor is a change",
    "internal/document/glimpse.ts",
    "isEditable(outer) && isSecret(outer)",
    "false"
  ],
  // What a press is for, and what it gets to
  [
    "a search that was given up takes the next press",
    "internal/document/reach.ts",
    "const isMeant = () => own === searches",
    "const isMeant = () => true"
  ],
  [
    "a press on a row is for a button that comes up in it",
    "internal/document/reach.ts",
    `isRisen(inner, isThere) && can !== "hover"`,
    "false"
  ],
  [
    "a button that comes up at the last moment gets a row's press",
    "internal/document/hear.ts",
    "controlIn(element, got) === controlIn(element, hit)",
    "true"
  ],
  [
    "a double-click presses what comes in the place of the first",
    "internal/document/hear.ts",
    "      now.isOver = true\n",
    ""
  ],
  [
    "a point that is none is the window's edge",
    "internal/page/performing.ts",
    "isPoint(target) && isNowhere(target)",
    "false"
  ],
  // Requests that may have done something
  ["a request whose answer was lost is made again", "internal/chrome/input.ts", "!isUnsent(errorText) || ", ""],
  ["a request that was sent on is made again", "internal/chrome/input.ts", " || document.redirects() > before", ""],
  [
    "a request that never left isn't made again",
    "internal/chrome/input.ts",
    "  !/^net::/.test(errorText) || ",
    "  false && "
  ],
  ["an empty page is a page that is ready", "internal/document/world.ts", "isLate || !isBare()", "true"],
  ["a model's acts go on after one that failed", "internal/tools/handlers.ts", "    unaware = asked\n", ""],
  [
    "a model's reads stop after an act that failed",
    "internal/tools/handlers.ts",
    "isAct && nth <= unaware",
    "nth <= unaware"
  ],
  // Somebody else's tabs
  [
    "a program's rules are for everybody's tabs",
    "internal/chrome/requests.ts",
    "if (isOwn && !(yield* isOwn(event))) return",
    ""
  ],
  ["a frame in a frame has no rules", "internal/chrome/whose.ts", `{ types: ["iframe"] }`, "{ types: [] }"],
  [
    "a frame that a script writes has no rules",
    "internal/chrome/whose.ts",
    "Effect.sync(() => frames.add(frameId))",
    "Effect.void"
  ],
  [
    "a site's worker has no rules",
    "internal/chrome/whose.ts",
    "sites.add(site)",
    "site"
  ],
  [
    "somebody else's worker stops a rule",
    "internal/chrome/requests.ts",
    `if (isShared && type !== "service_worker") return`,
    ""
  ],
  [
    "a popup of the program's is somebody else's",
    "internal/chrome/chrome.ts",
    "[info.openerId, info.targetId]",
    "[info.targetId]"
  ],
  // Browsers, tabs and walks
  [
    "a browser that is lost is handed out again",
    "Browser.ts",
    "Effect.forkIn(another, scope, { startImmediately: true })",
    "Effect.forkIn(another, scope)"
  ],
  ["two parts of a page have one id", "internal/document/facts.ts", "id + markOf(e)", "id"],
  [
    "a walk goes on in a tab that something else opened",
    "Walk.ts",
    "page.opener === id && !old.has(page.id)",
    "!old.has(page.id)"
  ],
  [
    "a walk goes on in any of too many tabs",
    "Walk.ts",
    "if (all.length === opens.length)",
    "if (all.length >= opens.length)"
  ],
  [
    "a walk ends at another site",
    "Walk.ts",
    "isLast ? Effect.andThen(yield* Ready, landed(step)) : yield* Ready",
    "yield* Ready"
  ]
]
const inStrokes: ReadonlyArray<Break> = [
  ["a stroke leaves the window", "HumanStrokes.ts", "Math.max(size - 1, a, b) }", "Infinity }"],
  ["a slow page makes a stroke late", "HumanStrokes.ts", "if (early < 0 && at !== end.at) return undefined", ""],
  ["every way is the same stroke", "HumanStrokes.ts", "Array.drop(strokes, first), choices)", "strokes, 1)"]
]
const inDiagram: ReadonlyArray<Break> = [
  ["a name that means several elements is a part", "DiagramHost.ts", " || others.length > 0", ""],
  ["a film's picture stays on the page", "DiagramHost.ts", "Page.evaluate(Schema.Unknown, clear), ", "Effect.void, "],
  ["a page that comes later keeps real time", "DiagramHost.ts", `yield* clock("hold", last)\n      `, ""],
  ["a film larger than its window is cut off", "DiagramHost.ts", "width > window.width || height > ", "0 > "],
  ["a camera's turn is lost", "DiagramHost.ts", "down !== 0 || across !== 0 || scale !== tall", "false"],
  ["poses are lost", "DiagramHost.ts", "poses.length > 0", "false"],
  ["timers due in one step run in any order", "internal/pageTime.ts", "a.due - b.due", "b.due - a.due"],
  ["a timer is late by its page's clock", "internal/pageTime.ts", "reach(Math.max(at, next[1].due))", "reach(at)"],
  ["a page's date goes on while it is held", "internal/pageTime.ts", "isHeld ? epoch + at : ", ""]
]

interface Report {
  readonly success: boolean
  readonly testResults: ReadonlyArray<{
    readonly message: string
    readonly assertionResults: ReadonlyArray<{ readonly status: string; readonly fullName: string }>
  }>
}
const here = join(import.meta.dir, "..")
const root = mkdtempSync(join(tmpdir(), "broken-"))
// One copy at the start, so that the library can be worked on meanwhile.
const whole = join(root, "whole")
for (const part of ["packages", "checks", "vitest.config.ts", "package.json"]) {
  // Another check may be building `dist`, and nothing here reads it.
  const filter = (path: string) => basename(path) !== "dist"
  cpSync(join(here, part), join(whole, part), { recursive: true, verbatimSymlinks: true, filter })
}
/** The breaks of each package, and where its tests are. */
const breaks = [
  ...inCdp.map((it) => ({ it, source: "packages/cdp/src", tests: ["packages/cdp"] })),
  ...inBrowser.map((it) => ({ it, source: "packages/browser/src", tests: ["packages/browser", "checks"] })),
  ...inStrokes.map((it) => ({ it, source: "packages/human-strokes/src", tests: ["packages/human-strokes"] })),
  ...inDiagram.map((it) => ({ it, source: "packages/diagram/src", tests: ["packages/diagram"] }))
]
const failedIn = ({ testResults }: Report) =>
  testResults.flatMap(({ assertionResults }) =>
    assertionResults.filter(({ status }) => status === "failed").map(({ fullName }) => fullName)
  )
const one = async ({ it: [what, file, from, to], source, tests }: typeof breaks[number], i: number) => {
  const copy = join(root, `${i}`)
  cpSync(whole, copy, { recursive: true, verbatimSymlinks: true })
  symlinkSync(join(here, "node_modules"), join(copy, "node_modules"))
  const path = join(copy, source, file)
  const text = readFileSync(path, "utf8")
  const places = text.split(from).length - 1
  if (places !== 1) return `NOT FOUND ${what} (${places} places)`
  writeFileSync(path, text.replace(from, () => to))
  const out = join(copy, "out.json")
  // The cache would be shared with whatever else runs, which may empty it.
  const options = ["--testTimeout=3000", "--fsModuleCache=false", "--reporter=json", `--outputFile=${out}`]
  const test = async (...more: ReadonlyArray<string>): Promise<Report | undefined> => {
    await $`bun --bun node_modules/.bin/vitest run ${tests} ${options} ${more}`.cwd(copy).quiet().nothrow()
    return existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : undefined
  }
  // The first test that fails is enough. Vitest may stop there before it has written down which one it was: then all run.
  const first = await test("--bail=1")
  const report = first !== undefined && !first.success && failedIn(first).length === 0 ? await test() : first
  if (report === undefined) return `DIDN'T RUN ${what}`
  rmSync(copy, { recursive: true })
  const { testResults } = report
  const failed = failedIn(report)
  if (failed.length > 0) return `noticed   ${what}: ${failed.join(" | ")}`
  // A file that couldn't run has noticed nothing: the break left no code, or something else is wrong.
  const broken = testResults.find(({ assertionResults, message }) => assertionResults.length === 0 && message !== "")
  return broken === undefined ? `UNNOTICED ${what}` : `DIDN'T RUN ${what}: ${broken.message.slice(0, 200)}`
}

const chosen = process.argv.slice(2)
const [part = 1, parts = 1] = (process.env["PART"] ?? "1/1").split("/").map(Number)
const queue = breaks.filter(({ it: [what] }, i) =>
  i % parts === part - 1 && (chosen.length === 0 || chosen.some((words) => what.includes(words)))
)
const results: Array<string> = []
let next = 0
const few = Number(process.env["AT_ONCE"] ?? Math.max(2, Math.min(4, Math.floor(availableParallelism() / 2))))
await Promise.all(Array.from({ length: few }, async () => {
  for (let i = next++; i < queue.length; i = next++) {
    const break_ = queue[i]
    if (break_ !== undefined) results[i] = await one(break_, i)
  }
}))
rmSync(root, { recursive: true })
console.log(results.join("\n"))
const noticed = results.filter((result) => result.startsWith("noticed")).length
console.log(`${noticed} of ${results.length} noticed`)
if (noticed < results.length || noticed === 0) process.exitCode = 1
