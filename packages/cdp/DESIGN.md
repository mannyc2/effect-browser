# Why it is made like this

For whoever changes this package. How to use it is in the [README](README.md).

## The question

Three designs were tried on the same twelve programs, those in [`examples`](examples) and a few lines more:

- **Strings.** `Cdp.send("Page.navigate", { url })`, typed by a map of names. Nothing is generated.
- **Functions.** `Page.navigate({ url })`: a function for each command and a value for each event, written by a script. The
  session is a service, so it comes from the context.
- **Clients.** `const { Page } = yield* Cdp.Session`: a session is a value with every domain on it, a `Proxy` made from types.

|                                                         | Strings                  | **Functions**                      | Clients                      |
| ------------------------------------------------------- | ------------------------ | ---------------------------------- | ---------------------------- |
| Chrome's words on hover, deprecated ones struck through | no                       | **yes**                            | for commands, not for events |
| The types say that a program needs a session            | yes                      | **yes**                            | no, it is passed along       |
| A piece written once runs on any target                 | yes                      | **yes**, also as a constant        | as a function of the session |
| The types say that `enable` needs a scope               | by a function of its own | **yes**                            | by a special case            |
| Events, answers and test scripts use                    | names                    | **the same values as programs**    | names                        |
| Two sessions in one function                            | `provideService`         | `provideService`                   | **plainest**                 |
| Weight of a command                                     | **none**                 | a line for each one used           | **none**                     |
| Files in the repository                                 | **none**                 | one for each domain, 400 KB in all | **none**                     |

Functions won because of the first five rows. A program that records requests is one constant, which runs on a page, and by
`Cdp.forEachTarget` on each of its frames and workers. That is what sessions are for in this protocol, and what a service is
for in Effect.

## What this choice is worse at

- A function that speaks to two sessions has to say `Effect.provideService(Cdp.Session, other)`.
- The types don't say which commands a target knows. `Page.enable` on a worker compiles, and Chrome refuses it.
- The protocol is of one version, the one in `package.json`. For a newer command there is `Cdp.command`, and for a newer
  version `bun add --exact devtools-protocol@latest && bun run generate`.
- 400 KB of written source are in the repository. A bundle gets only what is used.

## How it works

`internal/sessions.ts` is the whole truth about a connection: which sessions there are, who waits for which answer, who hears
which event, which questions are open. It is plain code without effects, and each message of Chrome's is dealt with in one go.
So nobody sees a state in between, what Chrome said before an answer is known before that answer, and the tests can go through
thousands of orders of things.

`internal/speaking.ts` makes effects of it, and `internal/connection.ts` connects it to a socket. `Cdp.ts` is what a program
uses. The rest is small.

## Decisions that may seem odd

- **`Queue`, not `Stream`, from `subscribe`.** A stream begins to listen when somebody runs it, which is too late: the command
  that causes the event has often been sent by then. `yield* Cdp.subscribe(…)` listens when it returns.
- **Finalizers don't wait.** While a page is on its way, Chrome answers nothing. A finalizer that waited for `Page.disable`
  would hold up the program, so what is switched off is told, not asked. The connection sends it before it closes, and waits
  for no longer than three seconds until it is gone: a network may be silent without having ended.
- **A session is given up only once what was told on it is answered.** Chrome may forget a command that it hasn't come to when
  the session goes. `Page.crash()`, told as the last thing in `Cdp.onTarget`, was lost in one of twenty runs.
- **A target's scope closes a turn after its session ends.** Else a fork that reads a queue would be interrupted before it has
  read what Chrome said last. It gets no more than that turn, as it may be one that never ends.
- **An answer to a question lives on when its handler is interrupted.** It is sent and can't be taken back. If Chrome refuses it,
  somebody still has to give another.
- **`Fetch.enable` ends with `Fetch.enable({ patterns: [] })`.** `Fetch.disable` loses the requests that Chrome is just about to
  tell of: they never go on.
- **No `filter` in `forEachTarget`.** Chrome takes a filter with `Target.setAutoAttach`, but a worker that it leaves out waits for
  a debugger all the same, and nobody is told. So all are attached, and those that aren't wanted go on at once.
- **Service workers come from the browser's session only.** Chrome tells of one on that session and again on each tab that uses it.
  It would be set up several times.
- **A popup that its opener can't reach answers nothing until it goes on**, though it does what it is told. So commands whose answer
  is empty aren't waited for there, which the generated files know from the protocol.
- **"Not attached to an active page" is sent again.** It comes between two pages, and Chrome has done nothing then.
- **`JSON.parse`, not a `Schema`, for each message.** A schema takes 3.5 µs for an event that JSON reads in half of one. What
  Chrome says is trusted to be what its protocol says, in one place: `internal/trusted.ts`.
- **A hand-made outbox, not a `Queue`, before the socket.** A queue wakes its reader in the next turn of the event loop. That was
  half the time of a small command.

## Where to look when something breaks

`bun run breaks` in the root breaks each promise on purpose and says which test notices. `RECORD=folder bun checks/run.ts` keeps
all that a real Chrome said, line by line. `test/model.test.ts` prints the shortest order of steps that goes wrong.
