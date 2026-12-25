/**
 * Promises 1 to 5 at once: whatever happens in whatever order, the program and Chrome agree on how things stand. A made-up
 * Chrome keeps books, and a program does what the steps say, over a real connection.
 */
import { Cdp, Fetch, Network, Page, type Protocol } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type * as Fiber from "effect/Fiber"
import * as Formatter from "effect/Formatter"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"

/** What may happen, and how often. The program does the first seven, Chrome the others. */
const steps = [
  ...Array.replicate("send", 4),
  ...Array.replicate("interrupt", 2),
  "subscribe",
  ...Array.replicate("handle", 2),
  "stop handling",
  ...Array.replicate("switch on", 2),
  ...Array.replicate("switch off", 2),
  ...Array.replicate("answer", 3),
  "refuse",
  ...Array.replicate("tell", 4),
  ...Array.replicate("ask", 3),
  ...Array.replicate("open", 2),
  "close",
  "crash",
  "detach",
  "lose"
]
const from0to = (maximum: number) => Schema.Int.check(Schema.isBetween({ minimum: 0, maximum }))
const Steps = Schema.Array(Schema.Tuple([from0to(steps.length - 1), from0to(11)])).check(Schema.isMaxLength(40))

const Command = Schema.fromJsonString(Schema.Struct({
  id: Schema.Int,
  method: Schema.String,
  params: Schema.Record(Schema.String, Schema.Unknown),
  sessionId: Schema.optional(Schema.String)
}))
type Command = typeof Command.Type
const read = /*#__PURE__*/ Schema.decodeUnknownEffect(Command)

/** What is known of one session. The program has it once `forEachTarget` gave it. */
class Book {
  session: Cdp.Session["Service"] | undefined
  /** Why it ended. */
  over: string | undefined
  told = 0
  /** How many parts of the program have the network on, and whether Chrome has. */
  parts = 0
  isOn = false
  isHeld = true
  /** How many answers each question got that Chrome took. */
  readonly questions = new Map<string, number>()
  readonly name: string
  readonly parent: Book | undefined
  constructor(name: string, parent?: Book) {
    this.name = name
    this.parent = parent
  }
}
/** A command of the program's, and how it has to end by what has happened. */
interface Sent {
  readonly book: Book
  readonly url: string
  readonly fiber: Fiber.Fiber<Protocol.Page.NavigateResponse, Cdp.Failure>
  ends?: string
}

const quiet = Effect.repeat(Effect.yieldNow, { times: 30 })
/** One of several, by a number that may be larger. */
const pick = <A>(all: ReadonlyArray<A>, at: number): A | undefined => all[at % Math.max(1, all.length)]

/** The first of several that is so. */
const first = <A>(all: Iterable<A>, isSo: (one: A) => boolean) => Option.getOrUndefined(Array.findFirst(all, isSo))

const world = Effect.gen(function*() {
  const inbox = yield* Queue.unbounded<string, Socket.SocketError>()
  const tell = (message: object) => Queue.offerUnsafe(inbox, Formatter.formatJson(message))
  const root = new Book("")
  const books = [root]
  /** The commands that wait for a step to be answered. */
  const waiting: Array<Command> = []

  const hear = (command: Command) => {
    const { id, method, params, sessionId } = command
    const book = first(books, ({ name }) => name === (sessionId ?? ""))
    if (book === undefined) return assert.fail(`${method} went to a session that never was`)
    // Chrome keeps the session of a tab that crashed, so what is on there is to be switched off, and its questions answered.
    if (book.over !== "crashed") assert.isUndefined(book.over, `${method} went to a session that is over`)
    if (method === "Network.enable") book.isOn = true
    if (method === "Network.disable") book.isOn = false
    if (method === "Runtime.runIfWaitingForDebugger") {
      assert.isTrue(book.isHeld, "a target was let go twice")
      assert.isTrue(book.session !== undefined, "a target was let go before it was set up")
      book.isHeld = false
    }
    if (method === "Fetch.failRequest" || method === "Fetch.continueRequest") {
      const requestId = String(params["requestId"])
      assert.strictEqual(book.questions.get(requestId), 0, `${requestId} was answered twice`)
      book.questions.set(requestId, 1)
    }
    if (method === "Page.navigate" || method === "Fetch.failRequest") return void waiting.push(command)
    tell({ id, sessionId, result: {} })
  }
  const failures: Array<unknown> = []
  const socket = Socket.make({
    reader: Effect.succeed({ pull: Queue.takeAll(inbox), upgrade: () => Effect.void }),
    writer: Effect.succeed({
      write: () => Effect.void,
      writeAll: (messages) =>
        Effect.forEach(messages, (message) => Effect.map(read(message), hear), { concurrency: 1, discard: true }).pipe(
          Effect.catchCause((cause) => Effect.sync(() => failures.push(Cause.squash(cause))))
        )
    })
  })

  const scope = yield* Effect.scope
  const session = Layer.provide(Cdp.layer, Layer.succeed(Socket.Socket, socket))
  root.session = Context.get(yield* Layer.build(session), Cdp.Session)
  root.isHeld = false
  yield* Cdp.forEachTarget(({ targetId }) =>
    Effect.map(Cdp.Session, (session) => {
      const book = first(books, ({ name }) => name === targetId)
      if (book !== undefined) book.session = session
    })
  ).pipe(Effect.provideService(Cdp.Session, root.session))
  const on = <A, E, R>(book: Book, effect: Effect.Effect<A, E, R>) =>
    Effect.provideService(effect, Cdp.Session, book.session ?? assert.fail(`${book.name} was never told of`))

  const sent: Array<Sent> = []
  const readers: Array<
    {
      readonly book: Book
      readonly from: number
      readonly events: Queue.Dequeue<{ readonly timestamp: number }, Cdp.SessionEnded>
    }
  > = []
  const handlers: Array<{ readonly book: Book; readonly scope: Scope.Closeable }> = []
  const parts: Array<{ readonly book: Book; readonly scope: Scope.Closeable }> = []
  const alive = () => Array.filter(books, ({ over }) => over === undefined)
  /** A session is over, with those in it, and so is every command on it. */
  const over = (book: Book, why: string) => {
    if (book.over !== undefined) return
    book.over = why
    for (const command of sent) if (command.book === book) command.ends ??= why
    for (const child of books) if (child.parent === book) over(child, why)
  }
  /** Chrome takes a command, or doesn't. */
  const answer = (command: Command | undefined, isTaken: boolean) => {
    if (command === undefined) return
    waiting.splice(waiting.indexOf(command), 1)
    const { id, params, sessionId } = command
    const book = first(books, ({ name }) => name === (sessionId ?? ""))
    if (book === undefined || book.over !== undefined) return
    tell(
      isTaken
        ? { id, sessionId, result: { frameId: params["url"] } }
        : { id, sessionId, error: { code: 1, message: "No." } }
    )
    if (command.method === "Fetch.failRequest" && !isTaken) book.questions.set(String(params["requestId"]), 0)
    const of = first(sent, ({ url }) => url === params["url"])
    if (of !== undefined) of.ends ??= isTaken ? `answered ${of.url}` : "refused"
  }

  const act: Record<string, (at: number) => Effect.Effect<unknown, never, never>> = {
    send: Effect.fnUntraced(function*(at) {
      const book = pick(books, at) ?? root
      const url = `${sent.length}`
      const fiber = yield* Effect.forkIn(on(book, Page.navigate({ url })), scope, { startImmediately: true })
      sent.push({ book, url, fiber, ...(book.over !== undefined && { ends: book.over }) })
    }),
    interrupt: (at) =>
      Effect.sync(() => {
        const command = pick(Array.filter(sent, ({ ends }) => ends === undefined), at)
        if (command === undefined) return
        command.ends = "interrupted"
        command.fiber.interruptUnsafe()
      }),
    subscribe: Effect.fnUntraced(function*(at) {
      const book = pick(books, at) ?? root
      const events = yield* Effect.provideService(on(book, Cdp.subscribe(Page.loadEventFired)), Scope.Scope, scope)
      readers.push({ book, from: book.told, events })
    }),
    handle: Effect.fnUntraced(function*(at) {
      const book = pick(books, at) ?? root
      const scope = yield* Scope.make()
      yield* Effect.provideService(
        on(
          book,
          Cdp.answer(Fetch.requestPaused, ({ requestId }) =>
            [
              Fetch.failRequest({ requestId, errorReason: "Failed" }),
              Effect.void,
              Effect.die("no"),
              Effect.never
            ][at % 4] ?? Effect.void)
        ),
        Scope.Scope,
        scope
      )
      handlers.push({ book, scope })
    }),
    "stop handling": (at) => {
      const [handler] = handlers.splice(at % Math.max(1, handlers.length), 1)
      // An answer that is on its way is waited for.
      return handler === undefined ? Effect.void : Effect.forkIn(Scope.close(handler.scope, Exit.void), scope)
    },
    "switch on": Effect.fnUntraced(function*(at) {
      const book = pick(books, at) ?? root
      const scope = yield* Scope.make()
      yield* Effect.ignore(Effect.provideService(on(book, Network.enable()), Scope.Scope, scope))
      book.parts++
      parts.push({ book, scope })
    }),
    "switch off": (at) => {
      const [part] = parts.splice(at % Math.max(1, parts.length), 1)
      if (part === undefined) return Effect.void
      part.book.parts--
      return Scope.close(part.scope, Exit.void)
    },
    answer: (at) => Effect.sync(() => answer(pick(waiting, at), true)),
    refuse: (at) => Effect.sync(() => answer(pick(waiting, at), false)),
    tell: (at) =>
      Effect.sync(() => {
        const book = pick(alive(), at)
        if (book !== undefined) {
          tell({ sessionId: book.name, method: "Page.loadEventFired", params: { timestamp: ++book.told } })
        }
      }),
    ask: (at) =>
      Effect.sync(() => {
        const book = pick(Array.filter(books, ({ over }) => over === undefined || over === "crashed"), at)
        const requestId = `request ${book?.name} ${book?.questions.size}`
        book?.questions.set(requestId, 0)
        if (book !== undefined) tell({ sessionId: book.name, method: "Fetch.requestPaused", params: { requestId } })
      }),
    open: (at) =>
      Effect.sync(() => {
        const parent = pick(alive(), at)
        if (parent === undefined) return
        const name = `target ${books.length}`
        books.push(new Book(name, parent))
        const targetInfo = { targetId: name, type: "page", canAccessOpener: at % 2 === 0 }
        tell({
          sessionId: parent.name,
          method: "Target.attachedToTarget",
          params: { sessionId: name, targetInfo, waitingForDebugger: true }
        })
      }),
    close: (at) =>
      Effect.sync(() => {
        const book = pick(alive().slice(1), at)
        if (book?.parent === undefined) return
        tell({ sessionId: book.parent.name, method: "Target.detachedFromTarget", params: { sessionId: book.name } })
        over(book, "closed")
      }),
    crash: (at) =>
      Effect.sync(() => {
        const book = pick(alive().slice(1), at)
        if (book === undefined) return
        tell({ sessionId: book.name, method: "Inspector.targetCrashed", params: {} })
        over(book, "crashed")
      }),
    detach: (at) =>
      Effect.sync(() => {
        const book = pick(alive().slice(1), at)
        if (book === undefined) return
        tell({ sessionId: book.name, method: "Inspector.detached", params: { reason: "replaced_with_devtools" } })
        over(book, "detached")
      }),
    // Rare, as nothing much happens after it.
    lose: (at) =>
      Effect.suspend(() => {
        if (at > 0) return Effect.void
        over(root, "lost")
        return Queue.fail(inbox, new Socket.SocketError({ reason: new Socket.SocketCloseError({ code: 1006 }) }))
      })
  }

  /** Program and Chrome agree. */
  const check = (done: string) => {
    for (const failure of failures) throw failure
    for (const { ends, fiber, url } of sent) {
      const exit = fiber.pollUnsafe()
      const got = exit && Exit.match(exit, {
        onSuccess: ({ frameId }) => `answered ${frameId}`,
        onFailure: (cause) => {
          if (Cause.hasInterruptsOnly(cause)) return "interrupted"
          const failure = Option.getOrThrow(Cause.findErrorOption(cause))
          return failure._tag === "SessionEnded" ? failure.because : "refused"
        }
      })
      assert.strictEqual(got, ends, `command ${url} after ${done}`)
    }
    for (const { isHeld, isOn, name, over, parts } of books) {
      if (over === "crashed" && parts === 0) assert.isFalse(isOn, `the network of ${name} after ${done}`)
      if (over !== undefined) continue
      assert.strictEqual(isOn, parts > 0, `the network of ${name} after ${done}`)
      assert.isFalse(isHeld, `${name} is still held after ${done}`)
    }
  }
  return { act, answer, books, check, failures, handlers, over, parts, readers, waiting }
})

/** Each question has one answer. Over a connection that is gone nothing is answered, also not for a crashed tab. */
const checkQuestions = (books: ReadonlyArray<Book>, done: string) => {
  if (books[0]?.over !== undefined) return
  for (const { over, questions } of books) {
    if (over !== undefined && over !== "crashed") continue
    for (const [question, answers] of questions) assert.strictEqual(answers, 1, `${question} after ${done}`)
  }
}

it.effect.prop(
  "program and Chrome agree on how things stand, whatever happens",
  { todo: Steps },
  ({ todo }) =>
    Effect.gen(function*() {
      const { act, answer, books, check, handlers, parts, readers, waiting } = yield* world
      const done: Array<string> = []
      for (const [step, at] of todo) {
        const name = steps[step] ?? ""
        done.push(`${name} ${at}`)
        yield* act[name]?.(at) ?? Effect.void
        yield* quiet
        check(Array.join(done, ", "))
      }
      // The program is done with everything, and Chrome with every command.
      while (parts.length > 0) yield* act["switch off"]?.(0) ?? Effect.void
      while (handlers.length > 0) yield* act["stop handling"]?.(0) ?? Effect.void
      yield* quiet
      while (waiting.length > 0) {
        answer(waiting[0], true)
        yield* quiet
      }
      check(Array.join(done, ", "))
      checkQuestions(books, Array.join(done, ", "))
      yield* act["lose"]?.(0) ?? Effect.void
      yield* quiet
      check(`${Array.join(done, ", ")}, and the loss of all`)
      for (const { book, events, from } of readers) {
        const seen: Array<number> = []
        const why = yield* Effect.flip(
          Stream.runForEach(Stream.fromQueue(events), ({ timestamp }) => Effect.sync(() => seen.push(timestamp)))
        )
        const all = Array.makeBy(book.told - from, (n) => from + n + 1)
        assert.deepStrictEqual([seen, why.because], [book.told === from ? [] : all, book.over])
      }
    }).pipe(Effect.scoped, Effect.provideService(Logger.CurrentLoggers, new Set())),
  {
    arbitrary: { runs: 3000 },
    timeout: 60_000
  }
)
