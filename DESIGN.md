# Design

An act is data, and a page performs it, as an `HttpClient` performs a request. Every function works on the page at hand, the
`Page` in its context. A local Chromium, a hosted one, another tab, the tab a model is on and a made-up page in a test differ
only in what you provide. Each step between a program and its page is a small Effect function with a default, so a common
program never names it, and one that needs another puts it in its place.

## What a user has to hold

1. **The page at hand.** A layer gives it. Each time one of these layers is provided, it gives a new browser or a new tab.
2. **An act.** How a program's acts are done is what you pipe the program through: `Act.guard`, `Act.transform`,
   `Act.pauseUntil`, `Presentation.perform`, `Browser.onRequest`. That reaches a model's tool calls too. A `Walk` is acts in a
   row, recorded to do again.
3. **The outline.** What a page shows is a tree of plain data. Locators, words and refs are functions over it.
4. **A change.** What happened is a stream of `Change`s, each with the act it followed. A `Moment` is some of them and a picture.
5. **One error.** `PageError` has a `reason`, and says whether trying again is safe.

## Where things live

| Folder in `packages/browser/src` | What it does                                                                                             |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| the folder itself                | What users see, and nothing else                                                                         |
| `internal/chrome`                | One tab of a real Chrome over its own protocol: tabs, input, pictures, requests                          |
| `internal/document`              | Our script in each page: its tree, what covers what, when it is quiet, what showed briefly. As source    |
| `internal/page`                  | What every kind of browser shares: acts and their guards, turns, outlines in words, changes, keys, rules |
| `internal/testing`               | One tab over happy-dom, with the same script                                                             |
| `internal/tools`                 | The tools for a model, and how they follow it from tab to tab                                            |

`bun run size` says how large each is. `packages/chromium` starts a Chrome on this machine. `packages/human-strokes`
has pointer paths that were recorded from people. `packages/diagram` lets effect-diagram's films play over a page, and holds
the page's own time while they are recorded. `release` has npm publish the packages.

The protocol itself is a package of its own, [`@effect-browser/cdp`](packages/cdp/README.md), for whoever needs Chrome's own
commands and nothing else. It knows nothing of this library.

## What Effect does inside

A session of Chrome's is a service, so what sets a tab up runs on the tab at hand. `PubSub` and `Stream` carry events. A
`TxRef` holds whose turn it is, so a tab's acts go in the order asked, guards included. `SubscriptionRef` holds what a
page shows, so a slow reader gets the newest. Effect's own locators find elements. `Context.Reference` holds the parts
that have a default, `Scope` closes tabs and the browser, and `LayerRef` changes a browser under a running program. A
request rule answers with an `HttpServerResponse`, as a route of Effect's own server does. `Toolkit` describes the tools
for a model, so `Chat`, `McpServer` and `DecisionModel` need no code of ours. Every public function that does something
is a span.

## Decisions

- **Chrome's own protocol, not Playwright.** At 80 ms a round trip, connecting, opening a small page and reading its title took
  1,260 ms with the old library, 752 ms with Playwright and 508 ms with this one. `goto` then also waits for half a second of
  quiet, which makes it 1,124 ms; `Page.Ready` changes that. Request rules reach popups, frames, workers and redirects, which
  Playwright's don't all do.
- **A request goes on only if every rule about it let it.** One that has no answer when its rule ends is blocked. Chrome can hold
  back only what opened while there was something to hold back. So it is asked from the start, for an address that nobody goes
  to, and a tab, frame or service worker from before is asked again on its own session. Where Chrome can't, a program with a
  rule fails before it begins.
- **In a Chrome that somebody else uses, a program keeps to its own tabs.** Its rules are for the tabs it opened, for all that
  opens from there, and for the workers of a site that one of them has been at, which serve every tab of that site. A box in
  another tab is left to whoever sees it.
- **A request that may have got there isn't made again.** A failed `goto` counts as having reached the page unless Chrome says
  that it never asked the server, as where nobody listens there. After a line that broke, an order may have been placed.
- **Another site says itself what it allows.** Its permission is made up only for a request that a rule answers.
- **Nothing counts as done that the page didn't notice.** Chrome reports a click as done even while a window of its own lies
  over the page and swallows it, such as its warning of a leaked password. The page's script listens for the pointer and for
  keys, so such an act fails and says so.
- **A press gets to what it is for, or to nothing.** After a button is found, the page may move it and put another in its place.
  The page's script hears of a press before the page does, and keeps it from the page if it would get to something else. The act
  is then tried again. Of 30 clicks on a button that swaps places with another every 65 ms, 7 to 11 pressed the wrong one
  before that. Now none does, and all 30 arrive unless the computer is too busy to keep up. What never holds still is pressed
  all the same, after a second. A press can also move what it presses, as where a field complains once it loses the cursor. The
  pointer then goes after that before it lets go, as a release beside a button is no click. A press at a point is for what was
  there when the page was last looked at.
- **A press and its release come to the page together.** Chrome makes no click of a press if the page draws the button anew
  before the release. So the page's script waits until the release is there too, and only then lets the press through. Of 30
  clicks on a button drawn anew every 60 ms, over a connection that stalled for 30 ms, 7 were clicks before that. Now all are.
  Where a field complains in between, and its form then draws the button anew, the act fails and says so. It isn't done again
  by itself, as the press may have done something.
- **A text goes to its field, or nowhere.** It is typed in keys, as a list of matches or a row of boxes for one digit each
  listens for those. Letters that an American keyboard has no key for, line breaks and all that is longer than 100 letters are
  put there without. After the first letter the page's script looks at what became of the cursor: where that stays, the rest
  comes at once, and where it moves, one letter at a time. If the page draws the field anew or takes the cursor away before
  that, the act is tried again. If it puts an empty field in place of a filled one, or goes on to another page, the act fails
  and says so.
- **A drag that is given up drops nothing.** The pointer leaves the window before it lets go.
- **Chrome only takes pictures of the whole window, and the page's script cuts parts out of them.** Chrome can cut them itself,
  but changes the tab's view while it does. Of two parts at once both came out wrong, and so did every picture after them, even
  of a new document. For a part beyond the window it tells the page for a moment that its window is one pixel wide. A picture
  under way while a page goes elsewhere is never answered, so it is asked for again in the new document: 7 pairs of 20 were lost
  before that, and none of 260 now.
- **A Chrome started here leaves nothing behind, unless asked to.** Its temporary files go into the folder of its profile, which
  is removed in the end; an installed Chrome left up to 400 KB elsewhere each time. A profile to keep is closed the way a person
  closes a browser. A signal ends Chrome before it has written down what pages stored: in 4 tries an installed Chrome lost the
  cookies twice and `localStorage` each time, a headless shell the cookies each time.
- **It is spoken to over a pipe, not a port.** Chrome ends by itself once the pipe closes, so none stays where a program is
  killed, and nobody else on the computer can speak to it. A shell waits beside it to remove the folder then. A program that
  wants a port too gives `--remote-debugging-port` in a command of its own.
- **The end of a scope waits for a browser for three seconds at most.** A finalizer can't be interrupted, and a network may be
  silent without having ended. So what is said there, such as that a tab be closed, goes on by itself after that.
- **To a browser elsewhere, Node offers no compression.** Its WebSocket ends the connection at a compressed message that holds
  more than 4 MB, and that can't be changed.
- **A change follows an act** if it comes within three seconds, unless that part of the page goes on by itself: its words
  changed twice in the last ten seconds without an act, as a clock's do, or lines came and went, as in a chat.
- **What shows too briefly to be read is a change too.** A long page is read anew only once it has changed and the computer
  gets to it, and by then a notice may be gone. So the page's script looks at what comes when it comes, by itself, and the
  next reading tells of it. The whole page costs one more entry in a set for each element that shows something. Between two
  readings the script looks at no more than 50 places of up to 50 elements each. Where more comes at once, a page is filling
  in, and only what the next reading finds is told.
- **A page on its way elsewhere can be called back.** Until the new document begins, Chrome asks the old one nothing, so a
  server that never answers would keep the page from being read or clicked. When a `goto` or a click is given up, Chrome is told
  to stop, as by the browser's stop button, and the page stays as it was. Where a link or a script leads, and nobody gives up,
  the server has 30 seconds to answer.
- **A page that hangs can be left.** Chrome would wait until its script is over, and one in an endless loop never is. So when
  the page says nothing for three seconds, and no dialog of it waits for an answer, that script is ended first.
- **A page is still** when two pictures of it, half a second apart, are the same and no live one differed in between. That no
  live picture comes says nothing: the connection may have stalled, and a tab that another covers hardly draws.
- **A page is settled** when it has loaded and nothing new has shown for half a second: 5 seconds at most, and one and a half
  where text only changes in place, like a clock, or where nothing is there to see yet.
- **A locator has to mean one element.** If several match, nothing is done and the error lists them.
- **A secret shows nowhere in words:** not in outlines, acts, errors, logs or a test's list of acts. That holds for a `Redacted`,
  for what is written in a field for a password, a card or a code, and for the tokens in an address. A program still has every
  address whole; `Address` leaves the secrets out when it is encoded. A `Redacted` for any other field is refused, since what
  that holds is there for everybody to read.
- **What a guard let pass is what happens.** Right before a press, with the pointer there already, the element, what is around it
  and where it leads are compared with what the guards judged. As that can take a while, only then is it made sure that nothing
  has moved. A price beside it may have moved a little, and a row may show buttons of its own. All else is judged once more, and
  an act whose target has changed again by then fails. A plain number that changes always counts, as it may be what tells one row
  from the next. That guards against accidents, not against a page that means harm, which can do anything when it is clicked.
- **A guard hears of the control, whatever was named.** A click at a point, or on the words in a button, is judged as one on the
  button or link around it, or on the field of a label, with the address where that leads or sends its form.
- **A walk stops rather than guesses.** An act is done again only to an element of the same role, name and surroundings, on the
  same site, and a secret goes only into a field for one. A number in a row counts as well, since it may be all that tells that
  row from the others. A new tab is known by the act that opened it. If more open than did, none is sure to be the one. A caller
  who knows better says so with `Walk.Likeness`, or lets a model go on from there.
- **A model goes to web addresses only.** `Page.goto` opens files too, as a program knows what it asks for.
- **Every tab believes that it is in front.** An installed Chrome hardly gives input to a tab that another one covers.
- **Effect's locators are marked experimental.** Using them means one vocabulary for browsers and for Effect's own UI tests, at
  the price of naming one minor version of Effect.

## Left out, because Effect or Chrome does it

Timeouts, retries, key repeats and delays. Waiting for a condition of your own: `Page.follow` with `Stream.filter` and
`Stream.runHead`. CSS selectors: `Page.evaluate`. A supervisor: `Browser.untilLost`, `Effect.timeoutOption`, `Effect.forever`.
An agent loop and its limits: `Chat.streamText`. A policy language: a guard is an effect, so it can ask a rule, a person or a
`DecisionModel`. Frame rates and buffers: `Stream`. Cookies, downloads, PDF, time zones, other picture formats: one command
each, through `Page.send`. A binding for Yielded: its agents take the toolkit as it is, and its runs an effect for what a model
sees before each turn.

## What it is worse at

- A picture shows what the page does, a card's number too. Only words and data go without secrets.
- A program's type doesn't say how its acts are done, so a forgotten guard is no type error. A guard sees acts only:
  `Page.send` and `Page.evaluate` go past it, and so does `Page.holding`: to hold Enter down may send a form.
- A picture shows the window and nothing beyond it. To see all of a long page, a program makes the window as long, and the page
  notices that. Changes are told of the whole page, so a `Moment` may tell of one that its picture doesn't show.
- What a page marks as `aria-busy` isn't looked at. `goto` ends early where nothing new shows while the content takes long.
- The words of an outline don't say where a link leads, so a model finds out by a click. A new title alone is no change.
- Chrome can't hold back what a shared worker sends that ran before the program connected, so rules fail there. In a Chrome that
  somebody else uses they don't, and such a worker goes on without. If the connection breaks, Chrome lets go on what it held back. A rule can't see what is in a picked file, so to read that fails.
- Of an iframe from another site only the place is known. It takes points, as a page drawn on a canvas does.
- Tests over happy-dom have no layout and run none of a page's scripts. Covering, hovering, dragging and pictures need Chrome.
  Forms, links and keys do there what they do in Chrome, by one rule for both (`internal/document/facts.ts`) where there is
  one, or the act fails. `packages/browser/test/alike.ts` holds programs that have to end alike in both.
- Every function fails with the same `PageError`, so the type doesn't say which reasons can occur.
- An installed Chrome on a Mac took 45 to 85 seconds to start 6 times in 240, when many were started at once. The launcher
  gives up after 30.

## Not built yet

The hosted browser (`@effect-browser/browserbase`, in a repository of its own), a drag in steps that guards see.
