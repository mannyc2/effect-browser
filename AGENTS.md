# Working here

- `bun run ready` is the gate: types, lint, tests, the README's code, breakages, a real Chrome, and the packages as npm gets
  them, under Node. It takes a few minutes, most of them for the breakages, and every core: `bun checks/break.ts WORDS` runs
  those with such words. On a computer with other work, leave it to CI on a pull request, and run one part at a time with
  `AT_ONCE=1`, as in `cd checks && AT_ONCE=1 bun lost.ts`.
  `CHROMIUM_PATH` names the Chrome to use. Run `bun run chrome` with an installed Chrome and with a headless shell before you
  call a change to `internal/chrome` or `internal/document` done, as the two differ. `bun checks/public.ts` visits real sites.
- The rules for Effect code are those of [effect-diagram](https://github.com/mannyc2/effect-diagram): its `docs/patterns.md` and
  `docs/layout.md`. The linter knows most.
- Read `node_modules/effect/AGENTS.md` before you write Effect code, and look for a function in Effect before you write one.
- Keep it small. `bun run size` says how large each part is: before you add, look for what can go.
- A new behaviour gets a test that fails without it. `checks/break.ts` breaks behaviours on purpose: add yours.
- `packages/cdp` is Chrome's protocol for anyone, and imports nothing from `effect-browser`. It has a README and a DESIGN of its
  own. `bun run generate` in it writes `src/domains` from the protocol files.
- The README is the whole manual. When a newcomer with nothing else guesses wrong, change the library or the README.
  `bun checks/trial.ts FOLDER` runs ten programs written that way, and the one in `packages/cdp/checks` eight for that library.
- No model calls and no hosted browsers in checks: models are scripted, and a local Chromium stands in for Browserbase.
- Release only when the owner asks: a version on npm can't be replaced. Raise `version` in every
  `packages/*/package.json`, write `release/notes.md` anew, get that onto `main`, and once CI has passed run `bun run release`
  from there, where the owner's browser is. `release/alchemy.run.ts` says what it does. npm publishes when the owner has signed
  in on its page and confirmed, which only the owner can. A package that npm never had needs a first version by hand before that.
- Never name the library's users, or commit keys, addresses of sessions or account ids.
