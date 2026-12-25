/** Behaviours to break one at a time, by the promise that each is part of: what, in which file, and which text by which. */
export const breaks: ReadonlyArray<readonly [what: string, file: string, from: string, to: string]> = [
  // 1. Nothing hangs
  [
    "a command waits on when its session ends",
    "internal/sessions.ts",
    "call.done(Exit.fail(new SessionEnded(",
    "void ((("
  ],
  [
    "a command fails before anybody knows that its session is over",
    "internal/sessions.ts",
    "    Deferred.doneUnsafe(state.ended, Exit.fail(why))",
    "    queueMicrotask(() => Deferred.doneUnsafe(state.ended, Exit.fail(why)))"
  ],
  ["nobody knows whether a command was sent", "internal/sessions.ts", ", unanswered: call.method", ""],
  [
    "a command to a session that is over waits",
    "internal/speaking.ts",
    "if (state.over !== undefined) return resume(Effect.fail(state.over))",
    ""
  ],
  [
    "events don't end with their session",
    "internal/sessions.ts",
    "for (const follower of followers) follower.end(why)",
    ""
  ],
  [
    "events asked for too late never end",
    "internal/speaking.ts",
    "if (state.over !== undefined) follower.end(state.over)",
    ""
  ],
  [
    "held questions don't end with their session",
    "internal/sessions.ts",
    "holder.end(why)",
    "void holder"
  ],
  [
    "questions asked for too late never end",
    "internal/speaking.ts",
    "if (state.over !== undefined) return holder.end(state.over)",
    "if (state.over !== undefined) return"
  ],
  [
    "sessions in a session outlive it",
    "internal/sessions.ts",
    "for (const child of state.children) end(child, why)",
    ""
  ],
  [
    "a crash goes unnoticed",
    "internal/sessions.ts",
    `"Inspector.targetCrashed": (state) => end(state, new SessionEnded({ because: "crashed" })),`,
    ""
  ],
  [
    "the loss of the connection goes unnoticed",
    "internal/connection.ts",
    "sessions.end(sessions.root, lost(Cause.squash(cause)))",
    "undefined"
  ],
  ["a silent connection holds up its own end", "internal/connection.ts", `"3 seconds"`, `"3 hours"`],
  [
    "nobody can give up a session that doesn't come",
    "internal/speaking.ts",
    "Effect.forkDetach(attached, { startImmediately: true })",
    "Effect.tap(Effect.forkDetach(attached, { startImmediately: true }), Fiber.await)"
  ],
  [
    "a tab that nobody waits for any more stays open",
    "Cdp.ts",
    "tell(Effect.flatMap(Fiber.join(opening)",
    "tell(Effect.flatMap(Effect.andThen(Fiber.interrupt(opening), Fiber.join(opening))"
  ],
  ["a session that Chrome doesn't know goes on", "internal/sessions.ts", "error?.code === noSuchSession", "false"],
  [
    "a command that is interrupted leaves something behind",
    "internal/speaking.ts",
    "return Effect.sync(() => calls.delete(id))",
    ""
  ],
  [
    "a command fails between two pages",
    "internal/speaking.ts",
    `error.why === "Not attached to an active page"`,
    "false"
  ],
  ["what is sent to a held tab that has gone seems done", "internal/state.ts", " && this.over === undefined", ""],
  // 2. No event lost, doubled or out of order
  [
    "a queue of events has a limit",
    "Cdp.ts",
    "? Queue.unbounded() : Queue.sliding",
    "? Queue.sliding(100) : Queue.sliding"
  ],
  ["the newest are not the newest", "Cdp.ts", "Queue.sliding(options.newest)", "Queue.dropping(options.newest)"],
  [
    "events are heard after the answers that they came before",
    "internal/sessions.ts",
    "for (const follower of state.followers.get(method) ?? []) follower.tell(params, method)",
    "for (const follower of state.followers.get(method) ?? []) setTimeout(() => follower.tell(params, method))"
  ],
  [
    "a listener is late",
    "Cdp.ts",
    "void run(Effect.scoped(logged(effect)))",
    "void run(Effect.andThen(Effect.yieldNow, Effect.scoped(logged(effect))))"
  ],
  [
    "events go on after the scope closed",
    "internal/speaking.ts",
    "() => Effect.sync(() => all.get(method)?.delete(one))",
    "() => Effect.void"
  ],
  [
    "what is left to read is lost with the session",
    "Cdp.ts",
    "tell: (params) => Queue.offerUnsafe(queue, params),\n    end: (why) => Queue.failCauseUnsafe(queue, Cause.fail(why))",
    "tell: (params) => Queue.offerUnsafe(queue, params),\n    end: () => Effect.runSync(Queue.shutdown(queue))"
  ],
  [
    "whoever asks for an event while it is told hears that one too",
    "internal/speaking.ts",
    "all.set(method, new Set([...all.get(method) ?? [], one]))",
    "all.set(method, (all.get(method) ?? new Set<A>()).add(one))"
  ],
  // 3. No target slips by
  ["targets don't wait to be set up", "Cdp.ts", "waitForDebuggerOnStart: true,", "waitForDebuggerOnStart: false,"],
  [
    "a target is let go before it is set up",
    "internal/sessions.ts",
    "if (holder !== undefined) return holder.ask(asked)",
    "if (holder !== undefined) holder.ask(asked)"
  ],
  [
    "what is only told lets a silent target go",
    "internal/speaking.ts",
    "ask(command, params, identity, !isTold)",
    "ask(command, params, identity, true)"
  ],
  [
    "a program goes on before the targets that are there are set up",
    "Cdp.ts",
    "yield* Effect.all(there, { concurrency: 1, discard: true })",
    ""
  ],
  [
    "those that aren't wanted are set up too",
    "Cdp.ts",
    "types?.includes(target.type) === false",
    "types?.includes(target.type) === undefined"
  ],
  [
    "a target that runs already is set up too late",
    "Cdp.ts",
    "Effect.forkScoped({ startImmediately: true })\n          )\n",
    "Effect.exit, Effect.flatMap((exit) => Effect.forkScoped(exit)))\n"
  ],
  ["targets below a target slip by", "Cdp.ts", "? below(all, within)", "? Effect.succeed(within)"],
  [
    "a target whose setup fails is not let go",
    "Cdp.ts",
    "Effect.scoped,\n            logged\n",
    "Effect.scoped\n"
  ],
  [
    "a program waits for a target that answers only once it is let go",
    "internal/speaking.ts",
    "if (letsGo) post(state, letGo)",
    ""
  ],
  [
    "what a silent target doesn't answer yet is waited for",
    "internal/speaking.ts",
    "return command.answersNothing",
    "return command.method === undefined"
  ],
  [
    "who asks later doesn't hear of the targets that are there",
    "internal/speaking.ts",
    "holder.ask({ on: state.id, key, question: newTarget, params: told, holders: [holder], isAnswered: false })",
    ""
  ],
  [
    "a tab that is loaded again after a crash slips by",
    "internal/sessions.ts",
    "begin(state.parent, { ...state.told, waitingForDebugger: false })",
    ""
  ],
  [
    "a fork misses what a target said last",
    "Cdp.ts",
    "Effect.onError(ended, () => Effect.yieldNow)",
    "ended"
  ],
  [
    "a session goes before what was told is done",
    "internal/speaking.ts",
    "Fiber.awaitAll(child.telling)",
    "Fiber.awaitAll([])"
  ],
  ["one's own session is told of as a new target", "internal/sessions.ts", "state.isOwn = true", ""],
  ["the targets there seem set up while an attach is under way", "Cdp.ts", "    yield* decided\n", ""],
  [
    "a session that may be an attach's is set up as another's",
    "internal/speaking.ts",
    "state.undecided.has(told)",
    "false"
  ],
  [
    "Chrome ends the sessions with the targets before it has done what was told there last",
    "Cdp.ts",
    "tell(Effect.andThen(told, Scope.close(attaching, Exit.void)))",
    "tell(Scope.close(attaching, Exit.void))"
  ],
  [
    "the sessions in a session that has gone are kept",
    "internal/sessions.ts",
    "for (const child of state.children) drop(child, why)",
    ""
  ],
  // 4. Exactly one answer
  [
    "a question that nobody answers stays open",
    "internal/sessions.ts",
    "post(whose, method, params)",
    "whose.id"
  ],
  [
    "a handler that gives no answer leaves the question open",
    "Cdp.ts",
    "Effect.ensuring(handler(asked, pass), pass)",
    "handler(asked, pass)"
  ],
  ["an answer is followed by the usual one", "internal/speaking.ts", "asked.isAnswered = true\n", ""],
  [
    "an answer that Chrome refuses counts",
    "internal/speaking.ts",
    "asked.isAnswered = Exit.isSuccess(answer)",
    "asked.isAnswered = true"
  ],
  [
    "an answer that Chrome refuses after its handler is gone was the only one",
    "internal/speaking.ts",
    "if (asked.holders[0] !== holder || holder === undefined) next(asked)",
    ""
  ],
  [
    "whoever gave an answer waits for Chrome though nobody wants it any more",
    "internal/speaking.ts",
    "{ state, method, done })\n    })",
    "{ state, method, done })\n    }).pipe(Effect.uninterruptible)"
  ],
  [
    "all parts answer at once",
    "internal/sessions.ts",
    "const [holder] = asked.holders\n",
    "const [holder, ...others] = asked.holders\n    for (const other of others) other.ask(asked)\n"
  ],
  [
    "the oldest part is asked first",
    "internal/sessions.ts",
    "Array.reverse(holders.get(question.method) ?? [])",
    "[...holders.get(question.method) ?? []]"
  ],
  [
    "questions that a program holds stay open when it is done",
    "internal/speaking.ts",
    "for (const asked of open()) pass(asked, holder)",
    ""
  ],
  [
    "a handler that throws ends the connection",
    "Cdp.ts",
    "  Effect.suspend(() => whole(handler(params)))",
    "  whole(handler(params))"
  ],
  ["frames of a screencast hide each other", "internal/sessions.ts", "if (!question.repeats) {", "{"],
  [
    "a tab that crashed waits for ever when it is loaded again",
    "internal/sessions.ts",
    `(state.over !== undefined && state.over.because !== "crashed")`,
    "state.over !== undefined"
  ],
  [
    "a session that only looks on answers for all",
    "internal/sessions.ts",
    "      [state, ...others],\n",
    "      [state],\n"
  ],
  [
    "two sessions ask the same question twice",
    "internal/sessions.ts",
    "if (Array.some(others, ({ open }) => Array.some([...open], (asked) => asked.key === key))) return",
    ""
  ],
  [
    "a dialog that somebody else answered is answered again",
    "internal/sessions.ts",
    `if (asked.key === "Page.javascriptDialogOpening") open.delete(asked)`,
    "void asked"
  ],
  // 5. Switched on, switched off
  ["what is on stays on", "internal/speaking.ts", "post(state, off.method, off.params)", "off.method"],
  [
    "the first part that is done switches off for all",
    "internal/speaking.ts",
    "if (Array.isReadonlyArrayEmpty(all())) post",
    "if (Array.isReadonlyArray(all())) post"
  ],
  [
    "a part gets only what the last one asked for",
    "internal/speaking.ts",
    "send(command, together(all()))",
    "send(command, own)"
  ],
  ["a list hides that somebody wants everything", "internal/options.ts", "(key in soFar && key in next)", "true"],
  ["auto-attaching goes on", "Cdp.ts", "params: { autoAttach: false,", "params: { autoAttach: true,"],
  [
    "what Chrome refused is asked for again with what others want",
    "internal/speaking.ts",
    "Effect.tapError(send(command, together(all())), () => leave)",
    "send(command, together(all()))"
  ],
  // 6. The whole protocol
  ["a command goes by another name", "domains/Page.ts", `"Page.navigate"`, `"Page.goto"`],
  // 7. Wherever there is a socket
  ["the headers aren't sent", "Cdp.ts", "plain(url), { headers })", "plain(url), {})"],
  ["Node isn't found", "internal/address.ts", `get("list"`, `get("version"`],
  ["a message over the pipe comes in one piece", "internal/pipe.ts", "[rest + first, ...others]", "[first, ...others]"],
  [
    "the end of a Chrome on a pipe goes unnoticed",
    "internal/pipe.ts",
    "Effect.mapError(pull,",
    "Effect.mapError(Effect.catchCause(pull, () => Effect.never),"
  ],
  ["a key in an address is shown", "internal/address.ts", `"$1$2"`, `"$&"`],
  [
    "a key isn't sent to where Chrome is asked for",
    "internal/address.ts",
    "url.pathname = `",
    `url.search = ""\n        url.pathname = \``
  ],
  [
    "a key isn't sent to the WebSocket",
    "internal/address.ts",
    "if (!searchParams.has(name))",
    "if (searchParams.has(name))"
  ],
  ["a user and a password aren't sent", "internal/address.ts", `(user !== ":"`, `(user === ":"`],
  // 8. Without a Chrome
  ["a script answers what it doesn't know", "TestCdp.ts", "telling.has(method)", "method === undefined"],
  ["what a reply tells comes on another session", "TestCdp.ts", "params, on = sessionId) =>", "params, on) =>"],
  [
    "a made-up tab never closes",
    "TestCdp.ts",
    "        return emit(Target.detachedFromTarget, { sessionId })\n",
    "        return Effect.void\n"
  ],
  [
    "two sessions with a made-up tab have one name",
    "TestCdp.ts",
    "for (let n = 2; sessions.has(sessionId); n++) sessionId = `${how} ${targetId} (${n})`",
    ""
  ],
  ["a recording comes ahead of the program", "TestCdp.ts", "if (isSent && id === undefined) return Effect.void", ""],
  [
    "a recording takes any parameters",
    "TestCdp.ts",
    "Frames.isSame({ ...frame, id: asked.id }, asked)",
    "frame.method === asked.method"
  ],
  // 9. What it did
  ["commands are no spans", "internal/speaking.ts", "}).pipe(spanned(command.method))", "})"],
  ["a span doesn't say on which session", "internal/speaking.ts", `"cdp.session": id,`, ""]
]
