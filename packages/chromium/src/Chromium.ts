/**
 * Starts a Chromium on this machine for as long as the program runs. Each time one of these layers is provided, it starts
 * another. To share one, provide it once around all that use it.
 *
 * In a container, have an init collect the processes that have ended, as with `docker run --init`. Without one, each Chromium
 * takes three seconds longer to end.
 */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Browser from "effect-browser/Browser"
import type * as Page from "effect-browser/Page"
import * as Array from "effect/Array"
import * as Config from "effect/Config"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as ChildProcess from "effect/process/ChildProcess"
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import * as String from "effect/String"

/** No Chromium was found, or it ended while it started. `message` holds what it wrote. */
export class ChromiumError extends Schema.TaggedError<ChromiumError, { readonly brand: unique symbol }>(
  "@effect-browser/chromium/Chromium/ChromiumError"
)("ChromiumError", { message: Schema.String }) {}

/** What starting a Chromium takes. `NodeServices.layer` and `BunServices.layer` have both. */
export type Needs = FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner

const isOwn = /*#__PURE__*/ Schema.is(ChromiumError)
const inWords = (error: { readonly message: string }): ChromiumError =>
  isOwn(error) ? error : new ChromiumError({ message: error.message })

/**
 * What each Chromium is given, whoever wrote its command. Without the last three, an installed Chrome fetches half a megabyte
 * for itself at each start, and opens only the first of the windows that a click asks for.
 */
const flags = [
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-popup-blocking"
]
/** Not for a profile that a person's own Chrome made: it couldn't read its cookies without the keychain. */
const noKeychain = ["--password-store=basic", "--use-mock-keychain"]
const usual = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser"
]
/** The Chromium that `CHROMIUM_PATH` names, or the one installed in a usual place. */
const found = /*#__PURE__*/ Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const chosen = Option.filter(yield* Config.option(Config.String("CHROMIUM_PATH")), String.isNonEmpty)
  const places = Option.match(chosen, { onNone: () => usual, onSome: Array.of })
  const there = yield* Effect.filter(places, (path) => fs.exists(path), { concurrency: 5 })
  const where = Option.match(chosen, {
    onNone: () => ". Set CHROMIUM_PATH to where it is.",
    onSome: (path) => ` at ${path}.`
  })
  return yield* Effect.fromOption(Array.head(there)).pipe(
    Effect.mapError(() => new ChromiumError({ message: `No Chromium was found${where}` }))
  )
}).pipe(/*#__PURE__*/ Effect.mapError(inWords))

/** The command `layer` starts, to add to: it finds Chromium by `CHROMIUM_PATH`, or where it is usually installed. */
export const headless: Effect.Effect<ChildProcess.StandardCommand, ChromiumError, FileSystem.FileSystem> =
  /*#__PURE__*/ Effect
    .map(found, (path) =>
      ChildProcess.make(path, [
        "--headless",
        "--window-size=1280,800",
        "--hide-scrollbars",
        "--mute-audio",
        ...noKeychain
      ]))

type Started = Effect.Success<ReturnType<typeof Cdp.socketPipe>>
/** The connection to a Chromium once it answers, and once it listens on a port too if that was asked for. */
const answering = Effect.fnUntraced(function*({ chrome, socket }: Started, hasPort: boolean, keeps: boolean) {
  const listens = yield* Deferred.make<void>()
  /** The last hundred lines that it wrote. */
  const log: Array<string> = []
  const ended = `Chromium ended while it started.${keeps ? " Its profile may be open in another Chrome." : ""}`
  const never = (what: string) =>
    Effect.failSync(() => new ChromiumError({ message: Array.join([what, ...log], "\n") }))
  const writing = yield* chrome.all.pipe( // to its end, as a full pipe would block Chromium
    Stream.decodeText(),
    Stream.splitLines,
    Stream.runForEach((line): Effect.Effect<unknown> =>
      String.startsWith(line, "DevTools listening on ")
        ? Deferred.succeed(listens, undefined)
        : Effect.sync(() => log.push(line) > 100 && log.shift())
    ),
    Effect.ignore,
    Effect.forkScoped
  )
  const reader = yield* socket.reader
  const writer = yield* socket.writer
  yield* writer.write(`{"id":0,"method":"Browser.getVersion"}`)
  yield* reader.pull.pipe(
    Effect.andThen(hasPort ? Deferred.await(listens) : Effect.void),
    Effect.catch(() => Effect.andThen(Fiber.await(writing), never(ended))),
    Effect.timeoutOrElse({
      duration: "30 seconds",
      orElse: () => never("Chromium didn't start within 30 seconds.")
    })
  )
  return { reader, writer }
})

/** Without this, Chrome covers a page with a warning once a leaked password is typed there, and the page gets no click. */
const preferences =
  `{"credentials_enable_service":false,"profile":{"password_manager_enabled":false,"password_manager_leak_detection":false}}`
/** An empty profile, gone with the scope. Chromium's temporary files go there too, as it leaves them behind. */
const newProfile = /*#__PURE__*/ Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Effect.acquireRelease(
    fs.makeTempDirectory({ prefix: "effect-browser-" }),
    (path) =>
      fs.remove(path, { recursive: true, force: true }).pipe(
        Effect.retry({ times: 9 }), // as something may still be written there
        Effect.ignore({ log: "Warn", message: "A folder of Chromium's couldn't be removed." })
      )
  )
  yield* fs.makeDirectory(`${path}/Default`)
  yield* fs.writeFileString(`${path}/Default/Preferences`, preferences)
  return path
})

/**
 * On Linux, Chrome makes a socket among its temporary files, and doesn't start if the path of that has over 107 characters. It
 * adds up to 53, as in `/com.google.chrome.for.testing.XXXXXX/SingletonSocket`.
 */
const isShort = (path: string) => String.length(path) <= 50
/**
 * Asks Chromium to close, and waits until it has. A signal ends its helpers too, and they write down what pages stored only
 * now and then.
 */
const closed = ({ reader, writer }: Effect.Success<ReturnType<typeof answering>>, { chrome }: Started) => {
  const reading = Effect.andThen(Effect.ignore(Effect.forever(reader.pull)), Effect.never) // to its end, as above
  return writer.write(`{"id":0,"method":"Browser.close"}`).pipe(
    Effect.andThen(Effect.raceFirst(chrome.exitCode, reading)),
    Effect.timeoutOption("10 seconds"),
    Effect.ignore
  )
}

/**
 * Chromium ends by itself once this program is gone. But if that was killed, nobody is left to remove the folder. So a shell
 * waits for the end of what it reads, which comes when this program has ended, however that was. It gives Chromium ten seconds
 * then. On a system without a shell, such as Windows, the folder stays.
 */
const afterwards = `read -r _; for _ in 1 2 3 4 5 6 7 8 9; do kill -0 "$1" && sleep 1; done; sleep 1; rm -rf "$0"`
const removing = (folder: string, { chrome }: Started) =>
  Effect.ignore(
    ChildProcess.make("sh", ["-c", afterwards, folder, `${chrome.pid}`], { stdout: "ignore", stderr: "ignore" })
  )

/**
 * The provider itself, for `Browser.layer`: a socket to the Chromium that a command starts. It goes over a pipe, so nobody else
 * can speak to this Chromium, unless the command has a `--remote-debugging-port` for them.
 */
export const socket = (command: ChildProcess.Command): Browser.Provider<ChromiumError, Needs> =>
  Layer.effect(
    Socket.Socket,
    Effect.gen(function*() {
      if (command._tag !== "StandardCommand") {
        return yield* new ChromiumError({ message: "Give one command, not a pipe of several." })
      }
      const has = (flag: string) =>
        Array.some(command.args, (arg) => !Redacted.isRedacted(arg) && String.startsWith(arg, `--${flag}`))
      const own = yield* newProfile
      const keeps = has("user-data-dir")
      const profile = keeps ? [] : [`--user-data-dir=${own}`, ...noKeychain]
      const { env, extendEnv = env === undefined } = command.options
      const started = yield* Cdp.socketPipe(
        ChildProcess.make(command.command, [...command.args, ...flags, ...profile, "about:blank"], {
          ...command.options,
          env: { MAC_CHROMIUM_TMPDIR: own, ...(isShort(own) ? { TMPDIR: own } : {}), ...env },
          extendEnv,
          stdin: "ignore",
          stdout: "pipe", // where it says that it left everything to another Chrome with the same profile
          stderr: "pipe",
          forceKillAfter: "2 seconds"
        })
      )
      yield* removing(own, started)
      const connection = yield* answering(started, has("remote-debugging-port"), keeps)
      if (keeps) yield* Effect.addFinalizer(() => closed(connection, started))
      return Socket.make({ reader: Effect.succeed(connection.reader), writer: Effect.succeed(connection.writer) })
    }).pipe(Effect.mapError(inWords))
  )

/**
 * The one your own command starts, such as another executable, more flags or a profile to keep. With a `--user-data-dir`,
 * what pages stored is there the next time, but for cookies without an end date. Two Chromiums can't have the same one open.
 *
 * `headless` has `--password-store=basic` and `--use-mock-keychain`. A command of your own on the same profile needs both too,
 * as Chrome can't read the cookies that it wrote without them. In such a profile an installed Chrome may cover the page with
 * a warning once a leaked password is typed there.
 */
export const layerCommand = (
  command: ChildProcess.Command
): Layer.Layer<Browser.Browser | Page.Page, ChromiumError, Needs> =>
  Browser.layer.pipe(
    Layer.catch((lost) => Layer.effectContext(Effect.fail(inWords(lost)))),
    Layer.provide(socket(command)),
    Layer.fresh
  )

/** A headless Chromium with an empty profile, and its first page. */
export const layer: Layer.Layer<Browser.Browser | Page.Page, ChromiumError, Needs> = /*#__PURE__*/ Layer.fresh(
  /*#__PURE__*/ Layer.unwrap(/*#__PURE__*/ Effect.map(headless, layerCommand))
)
/** The same, in a window you can see. */
export const layerWindow: Layer.Layer<Browser.Browser | Page.Page, ChromiumError, Needs> = /*#__PURE__*/ Layer.fresh(
  /*#__PURE__*/ Layer.unwrap(
    /*#__PURE__*/ Effect.map(found, (path) => layerCommand(ChildProcess.make(path, noKeychain)))
  )
)
