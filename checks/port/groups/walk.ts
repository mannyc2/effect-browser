/**
 * Walk: recording what was done on a page and doing it again. The new library's own is still being written, so these are
 * collected only.
 */
import { left } from "../harness.ts"

const why = "Walk is still being written"
const walk = (id: string, says: string, ...from: ReadonlyArray<string>) => left(`walk.${id}`, says, ["G5"], from, why)

export default [
  // Recording
  walk(
    "recorded",
    "Makes a plan of what was done on one page: each act that ended well, what it was done to, and where the page was then",
    "Walk.test.ts:254"
  ),
  walk("recorded-long", "Keeps where each act led, however much the page did after it", "Walk.test.ts:434"),
  walk(
    "typed-not-kept",
    "Never keeps what was typed: the program gives it again when the plan is replayed",
    "Walk.test.ts:284",
    "Walk.test.ts:579"
  ),
  walk(
    "saved",
    "Reads a saved plan back, and refuses one that another version wrote or that makes no sense",
    "Walk.test.ts:293",
    "Walk.test.ts:304",
    "Walk.steps.test.ts:289"
  ),

  // Replaying on a page that is another one by now
  walk("replayed", "Does a recorded plan again and ends in the same place", "Walk.test.ts:652"),
  walk("order", "Finds the same thing whatever order the page has by now", "Walk.test.ts:88", "Walk.test.ts:652"),
  walk(
    "moved",
    "Finds things that are lower on the page now, out of view, or served from another address",
    "Walk.test.ts:652"
  ),
  walk("slow", "Waits for a page that shows nothing for its first seconds", "Walk.test.ts:652"),
  walk("covered", "Presses nothing while something covers it, and says so", "Walk.test.ts:652"),
  walk(
    "renamed",
    "Stops where what it looks for is called something else now, and says that it is missing",
    "Walk.test.ts:652",
    "Walk.test.ts:166"
  ),
  walk(
    "twice",
    "Stops where there are two that fit equally, and says so, rather than take the first",
    "Walk.test.ts:126",
    "Walk.test.ts:652"
  ),
  walk(
    "gone",
    "Stops where the thing itself has gone and only one like it is left, such as another row's button or another product's",
    "Walk.test.ts:111",
    "Walk.test.ts:144",
    "Walk.test.ts:652"
  ),
  walk("added", "Finds the right one where a new one like it was put before it", "Walk.test.ts:652"),
  walk(
    "exact-first",
    "Prefers the field with the recorded name to one whose name only has its words",
    "Walk.test.ts:158"
  ),
  walk("password", "Never types a password into a field that shows it by now", "Walk.test.ts:652"),
  walk("canvas", "Presses the same place in a canvas, wherever the canvas is by now", "Walk.test.ts:652"),
  walk("focus", "Gives a key to the field it was recorded on, wherever the cursor is now", "Walk.test.ts:453"),
  walk("adds-to", "Types into a field without emptying it where it was recorded so", "Walk.test.ts:478"),
  walk(
    "addresses",
    "Goes to each recorded address, and takes one that holds a secret from the program",
    "Walk.test.ts:534"
  ),
  walk("other-site", "Says so when it ends on another site than the recorded one", "Walk.test.ts:507"),
  walk("texts-first", "Asks for every text that it will need before it does anything", "Walk.test.ts:579"),

  // One step at a time, and going on after a failure
  walk(
    "checked",
    "Says a step is done only when the page shows what the step was to bring about",
    "Walk.navigation.test.ts:172",
    "Walk.steps.test.ts:565"
  ),
  walk(
    "skips",
    "Skips a step whose result is there already, such as a box that is ticked, rather than undo it",
    "Walk.steps.test.ts:618",
    "Walk.steps.test.ts:569"
  ),
  walk(
    "once",
    "Never does a step again that may have been done, such as an order whose answer was lost: it looks first, and says so if it can't know",
    "Walk.steps.test.ts:84",
    "Walk.steps.test.ts:164",
    "Walk.steps.test.ts:681"
  ),
  walk(
    "notice",
    "Doesn't take a notice that comes and goes for proof that a lost step was done",
    "Walk.steps.test.ts:715"
  ),
  walk(
    "repeatable",
    "Does again, after a failure, what does no harm twice: going to an address, choosing, scrolling",
    "Walk.steps.test.ts:327"
  ),
  walk(
    "where-it-stopped",
    "Says where it stopped and whether anything was sent, so that a program can go on from there, also in a new process",
    "Walk.steps.test.ts:105",
    "Walk.steps.test.ts:134",
    "Walk.steps.test.ts:753"
  ),
  walk(
    "canceled",
    "Keeps what it knows of a step that was canceled in the middle, and doesn't repeat it blindly",
    "Walk.steps.test.ts:792"
  ),
  walk(
    "impossible",
    "Refuses what a step can never bring about, such as a ticked link, before it does anything",
    "Walk.steps.test.ts:376"
  ),
  walk(
    "bounded",
    "Gives up looking for a result in the time it was given: before the step, after it, and when going on",
    "Walk.steps.test.ts:419",
    "Walk.steps.test.ts:947"
  ),
  walk(
    "arrives-late",
    "Waits for a page that a step leads to by way of others, and says so if it doesn't come in time",
    "Walk.steps.test.ts:881",
    "Walk.steps.test.ts:918",
    "Walk.steps.test.ts:838"
  ),
  walk(
    "not-its-own",
    "Doesn't take a page that an earlier step led to for the result of this one",
    "Walk.navigation.test.ts:84"
  ),
  walk(
    "saves-late",
    "Lets a page finish saving what was typed before the next step leaves it",
    "Walk.settle.test.ts:132"
  ),
  walk("live-page", "Ends on a page that never stops changing", "Walk.settle.test.ts:63", "Walk.settle.test.ts:99")
]
