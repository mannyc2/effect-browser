**An early version.** `npm install effect-browser@alpha @effect-browser/chromium@alpha effect @effect/platform-node`

## New

- **`Walk`** notes what a program did in a page, and does it again without a model.
- **`@effect-browser/cdp`** is Chrome's DevTools Protocol as a library of its own, with a README for those who need no more than
  that. `effect-browser` is built on it now.
- **`@effect-browser/human-strokes`** has pointer paths recorded from people, and **`@effect-browser/diagram`** plays and records
  the films of [effect-diagram](https://github.com/mannyc2/effect-diagram) over a page.
- Browsers at a service: `Browser.layerUrl` takes `https://` and `wss://` addresses, and a `Redacted` one shows in no log.
- `Locator.role` finds a role with the states of a page, and a model reads long pages from where it stopped.

## What a program may notice

- A `Redacted` text is refused by a field that isn't for a secret, as anyone could read it there.
- A guard lets through only what it judged: the same control, with the same words, that leads to the same place.
- A press gets to what it is for or to nothing, also the second one of a double-click, and the one on a row where a button comes up.
- A failed `goto` counts as having reached the page unless Chrome says that it never asked the server. A retry that looks at
  `isRetryable` no longer orders twice.
- `Page.check` fails where the box stays as it was.
- Once a tool call of a model has failed, the acts that it asked for with that one aren't done.
- In a Chrome that somebody else uses, rules for requests and answers to boxes are for the program's own tabs only.
- A tab that crashed leaves `Browser.pages`, and is a new tab once it is loaded again. A request whose answer Chrome refuses is blocked.
- `goto` waits a little longer on a page that shows nothing yet.
- Walks recorded with an earlier build of `main` don't say which act opened a tab, so they stop where they need another one.

## Known faults

Each is in an [issue](https://github.com/mannyc2/effect-browser/issues), with more of them.

- **Walk.** It doesn't look at headings: where the thing it knew is gone and only one like it is left under another heading, it takes
  that one. After a stop at an act that may have been done, `left` begins with that act, so look before you replay it.
- **Guards** aren't told where `Page.back` leads. To keep a program on one site, use a rule for requests, as the README shows.
- **A guard that takes a second** fails an act in a row whose clock shows seconds. So does `Presentation` where a button counts down.
- **A box that asks whether to leave the page**, answered with no after a click, makes the next acts in that tab slow.
- **`reload` and `back`** succeed on Chrome's own error page.
- **A drag** goes to its end in one move, and a list that waits for a few pixels of movement first may not take it.
- **`Page.layerOpenedBy`**, given up before the tab has come, leaves that tab open.
- **A field in a label** whose script adds a list to that label isn't found by the label's words alone.
- **Buttons that are wholly transparent** until the pointer comes are in `Page.text` and in outlines.
- **An act given up in the middle of a text**, over a slow line, may still bring one letter to the page.
- **A link that is a part of a picture** gives a guard no address for a click at a point, in the headless shell.
- **On Node**, a browser that takes the connection and never answers keeps a program alive that has given it up.
- **`Cdp.layerPipe`** ends Chrome by a signal, so a profile to keep may lose what pages stored last. `@effect-browser/chromium` doesn't.
