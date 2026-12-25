/**
 * Starts a Chromium on this machine for as long as the program runs. Each time one of these layers is provided, it starts
 * another. To share one, provide it once around all that use it.
 */
import * as Browser from "effect-browser/Browser"
import type * as Page from "effect-browser/Page"
import * as Array from "effect/Array"
import * as Config from "effect/Config"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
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

const flags = [
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--password-store=basic",
  "--use-mock-keychain"
]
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
export const headless: Effect.Effect<ChildProcess.Command, ChromiumError, FileSystem.FileSystem> = /*#__PURE__*/ Effect
  .map(found, (path) =>
    ChildProcess.make(path, [
      "--headless",
      "--window-size=1280,800",
      "--hide-scrollbars",
      "--mute-audio",
      ...flags
    ]))

const listening = /^DevTools listening on (ws:.+)$/
/** The address that a Chromium writes once it listens. The rest of what it writes says why, if it never does. */
const addressOf = Effect.fnUntraced(function*(chromium: ChildProcessSpawner.ChildProcessHandle) {
  const address = yield* Deferred.make<string, ChromiumError>()
  const log: Array<string> = []
  const never = (what: string) =>
    Effect.failSync(() => new ChromiumError({ message: Array.join([what, ...log], "\n") }))
  yield* chromium.stderr.pipe( // to its end, as a full pipe would block Chromium
    Stream.decodeText(),
    Stream.splitLines,
    Stream.runForEach((line): Effect.Effect<unknown> => {
      const [, url] = listening.exec(line) ?? []
      return url === undefined ? Effect.sync(() => log.push(line)) : Deferred.succeed(address, url)
    }),
    Effect.ignore,
    Effect.andThen(Deferred.complete(address, never("Chromium ended while it started."))),
    Effect.forkScoped
  )
  return yield* Effect.timeoutOrElse(Deferred.await(address), {
    duration: "30 seconds",
    orElse: () => never("Chromium didn't start within 30 seconds.")
  })
})

/** Without this, Chrome covers a page with a warning once a leaked password is typed there, and the page gets no click. */
const preferences =
  `{"credentials_enable_service":false,"profile":{"password_manager_enabled":false,"password_manager_leak_detection":false}}`
/** An empty profile, gone with the scope. */
const newProfile = /*#__PURE__*/ Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* fs.makeTempDirectoryScoped({ prefix: "effect-browser-" })
  yield* fs.makeDirectory(`${path}/Default`)
  yield* fs.writeFileString(`${path}/Default/Preferences`, preferences)
  return path
})

/** The provider itself, for `Browser.layer`: a socket to the Chromium that a command starts. */
export const socket = (command: ChildProcess.Command): Browser.Provider<ChromiumError, Needs> =>
  Layer.unwrap(
    Effect.gen(function*() {
      if (command._tag !== "StandardCommand") {
        return yield* new ChromiumError({ message: "Give one command, not a pipe of several." })
      }
      const has = (flag: string) =>
        Array.some(command.args, (arg) => !Redacted.isRedacted(arg) && String.startsWith(arg, `--${flag}`))
      const profile = has("user-data-dir") ? [] : [`--user-data-dir=${yield* newProfile}`]
      const port = has("remote-debugging-port") ? [] : ["--remote-debugging-port=0"]
      const chromium = yield* ChildProcess.make(
        command.command,
        [...command.args, ...port, ...profile, "about:blank"],
        {
          ...command.options,
          stdin: "ignore",
          stdout: "ignore",
          stderr: "pipe",
          forceKillAfter: "2 seconds"
        }
      )
      return Layer.provide(Socket.layerWebSocket(yield* addressOf(chromium)), Socket.layerWebSocketConstructorGlobal)
    }).pipe(Effect.mapError(inWords))
  )

/** The one your own command starts, such as another executable, more flags or a profile to keep. */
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
  /*#__PURE__*/ Layer.unwrap(/*#__PURE__*/ Effect.map(found, (path) => layerCommand(ChildProcess.make(path, flags))))
)
