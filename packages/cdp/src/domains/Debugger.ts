/**
 * Debugger domain exposes JavaScript debugging capabilities. It allows setting and removing
 * breakpoints, stepping through execution, exploring stack traces, etc.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn, question } from "../internal/definitions.ts"

/** Continues execution until specific location is reached. */
export const continueToLocation = /*#__PURE__*/ command<[params: Protocol.Debugger.ContinueToLocationRequest], void>(
  "Debugger.continueToLocation",
  true
)

/** Disables debugger for given page. */
export const disable = /*#__PURE__*/ command<[], void>("Debugger.disable", true)

/**
 * Enables debugger for the given page. Clients should not assume that the debugging has been
 * enabled until the result for this command is received.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<
  [params?: Protocol.Debugger.EnableRequest],
  Protocol.Debugger.EnableResponse
>("Debugger.enable", { method: "Debugger.disable", params: {} })

/** Evaluates expression on a given call frame. */
export const evaluateOnCallFrame = /*#__PURE__*/ command<
  [params: Protocol.Debugger.EvaluateOnCallFrameRequest],
  Protocol.Debugger.EvaluateOnCallFrameResponse
>("Debugger.evaluateOnCallFrame")

/**
 * Returns possible locations for breakpoint. scriptId in start and end range locations should be
 * the same.
 */
export const getPossibleBreakpoints = /*#__PURE__*/ command<
  [params: Protocol.Debugger.GetPossibleBreakpointsRequest],
  Protocol.Debugger.GetPossibleBreakpointsResponse
>("Debugger.getPossibleBreakpoints")

/**
 * Returns the current scope chain of the given call frame. Unlike the scope chain reported
 * with the `paused` event, it reflects changes made to variables since then (e.g. via
 * `evaluateOnCallFrame` or `setVariableValue`).
 * @experimental
 */
export const getScopeChain = /*#__PURE__*/ command<
  [params: Protocol.Debugger.GetScopeChainRequest],
  Protocol.Debugger.GetScopeChainResponse
>("Debugger.getScopeChain")

/** Returns source for the script with given id. */
export const getScriptSource = /*#__PURE__*/ command<
  [params: Protocol.Debugger.GetScriptSourceRequest],
  Protocol.Debugger.GetScriptSourceResponse
>("Debugger.getScriptSource")

/** @experimental */
export const disassembleWasmModule = /*#__PURE__*/ command<
  [params: Protocol.Debugger.DisassembleWasmModuleRequest],
  Protocol.Debugger.DisassembleWasmModuleResponse
>("Debugger.disassembleWasmModule")

/**
 * Disassemble the next chunk of lines for the module corresponding to the
 * stream. If disassembly is complete, this API will invalidate the streamId
 * and return an empty chunk. Any subsequent calls for the now invalid stream
 * will return errors.
 * @experimental
 */
export const nextWasmDisassemblyChunk = /*#__PURE__*/ command<
  [params: Protocol.Debugger.NextWasmDisassemblyChunkRequest],
  Protocol.Debugger.NextWasmDisassemblyChunkResponse
>("Debugger.nextWasmDisassemblyChunk")

/**
 * This command is deprecated. Use getScriptSource instead.
 * @deprecated
 */
export const getWasmBytecode = /*#__PURE__*/ command<
  [params: Protocol.Debugger.GetWasmBytecodeRequest],
  Protocol.Debugger.GetWasmBytecodeResponse
>("Debugger.getWasmBytecode")

/**
 * Returns stack trace with given `stackTraceId`.
 * @experimental
 */
export const getStackTrace = /*#__PURE__*/ command<
  [params: Protocol.Debugger.GetStackTraceRequest],
  Protocol.Debugger.GetStackTraceResponse
>("Debugger.getStackTrace")

/** Stops on the next JavaScript statement. */
export const pause = /*#__PURE__*/ command<[], void>("Debugger.pause", true)

/**
 * @deprecated
 * @experimental
 */
export const pauseOnAsyncCall = /*#__PURE__*/ command<[params: Protocol.Debugger.PauseOnAsyncCallRequest], void>(
  "Debugger.pauseOnAsyncCall",
  true
)

/** Removes JavaScript breakpoint. */
export const removeBreakpoint = /*#__PURE__*/ command<[params: Protocol.Debugger.RemoveBreakpointRequest], void>(
  "Debugger.removeBreakpoint",
  true
)

/**
 * Restarts particular call frame from the beginning. The old, deprecated
 * behavior of `restartFrame` is to stay paused and allow further CDP commands
 * after a restart was scheduled. This can cause problems with restarting, so
 * we now continue execution immediatly after it has been scheduled until we
 * reach the beginning of the restarted frame.
 *
 * To stay back-wards compatible, `restartFrame` now expects a `mode`
 * parameter to be present. If the `mode` parameter is missing, `restartFrame`
 * errors out.
 *
 * The various return values are deprecated and `callFrames` is always empty.
 * Use the call frames from the `Debugger#paused` events instead, that fires
 * once V8 pauses at the beginning of the restarted function.
 */
export const restartFrame = /*#__PURE__*/ command<
  [params: Protocol.Debugger.RestartFrameRequest],
  Protocol.Debugger.RestartFrameResponse
>("Debugger.restartFrame")

/** Resumes JavaScript execution. */
export const resume = /*#__PURE__*/ command<[params?: Protocol.Debugger.ResumeRequest], void>("Debugger.resume", true)

/** Searches for given string in script content. */
export const searchInContent = /*#__PURE__*/ command<
  [params: Protocol.Debugger.SearchInContentRequest],
  Protocol.Debugger.SearchInContentResponse
>("Debugger.searchInContent")

/** Enables or disables async call stacks tracking. */
export const setAsyncCallStackDepth = /*#__PURE__*/ command<
  [params: Protocol.Debugger.SetAsyncCallStackDepthRequest],
  void
>("Debugger.setAsyncCallStackDepth", true)

/**
 * Replace previous blackbox execution contexts with passed ones. Forces backend to skip
 * stepping/pausing in scripts in these execution contexts. VM will try to leave blackboxed script by
 * performing 'step in' several times, finally resorting to 'step out' if unsuccessful.
 * @experimental
 */
export const setBlackboxExecutionContexts = /*#__PURE__*/ command<
  [params: Protocol.Debugger.SetBlackboxExecutionContextsRequest],
  void
>("Debugger.setBlackboxExecutionContexts", true)

/**
 * Replace previous blackbox patterns with passed ones. Forces backend to skip stepping/pausing in
 * scripts with url matching one of the patterns. VM will try to leave blackboxed script by
 * performing 'step in' several times, finally resorting to 'step out' if unsuccessful.
 * @experimental
 */
export const setBlackboxPatterns = /*#__PURE__*/ command<[params: Protocol.Debugger.SetBlackboxPatternsRequest], void>(
  "Debugger.setBlackboxPatterns",
  true
)

/**
 * Makes backend skip steps in the script in blackboxed ranges. VM will try leave blacklisted
 * scripts by performing 'step in' several times, finally resorting to 'step out' if unsuccessful.
 * Positions array contains positions where blackbox state is changed. First interval isn't
 * blackboxed. Array should be sorted.
 * @experimental
 */
export const setBlackboxedRanges = /*#__PURE__*/ command<[params: Protocol.Debugger.SetBlackboxedRangesRequest], void>(
  "Debugger.setBlackboxedRanges",
  true
)

/** Sets JavaScript breakpoint at a given location. */
export const setBreakpoint = /*#__PURE__*/ command<
  [params: Protocol.Debugger.SetBreakpointRequest],
  Protocol.Debugger.SetBreakpointResponse
>("Debugger.setBreakpoint")

/** Sets instrumentation breakpoint. */
export const setInstrumentationBreakpoint = /*#__PURE__*/ command<
  [params: Protocol.Debugger.SetInstrumentationBreakpointRequest],
  Protocol.Debugger.SetInstrumentationBreakpointResponse
>("Debugger.setInstrumentationBreakpoint")

/**
 * Sets JavaScript breakpoint at given location specified either by URL or URL regex. Once this
 * command is issued, all existing parsed scripts will have breakpoints resolved and returned in
 * `locations` property. Further matching script parsing will result in subsequent
 * `breakpointResolved` events issued. This logical breakpoint will survive page reloads.
 */
export const setBreakpointByUrl = /*#__PURE__*/ command<
  [params: Protocol.Debugger.SetBreakpointByUrlRequest],
  Protocol.Debugger.SetBreakpointByUrlResponse
>("Debugger.setBreakpointByUrl")

/**
 * Sets JavaScript breakpoint before each call to the given function.
 * If another function was created from the same source as a given one,
 * calling it will also trigger the breakpoint.
 * @experimental
 */
export const setBreakpointOnFunctionCall = /*#__PURE__*/ command<
  [params: Protocol.Debugger.SetBreakpointOnFunctionCallRequest],
  Protocol.Debugger.SetBreakpointOnFunctionCallResponse
>("Debugger.setBreakpointOnFunctionCall")

/** Activates / deactivates all breakpoints on the page. */
export const setBreakpointsActive = /*#__PURE__*/ command<
  [params: Protocol.Debugger.SetBreakpointsActiveRequest],
  void
>("Debugger.setBreakpointsActive", true)

/**
 * Defines pause on exceptions state. Can be set to stop on all exceptions, uncaught exceptions,
 * or caught exceptions, no exceptions. Initial pause on exceptions state is `none`.
 */
export const setPauseOnExceptions = /*#__PURE__*/ command<
  [params: Protocol.Debugger.SetPauseOnExceptionsRequest],
  void
>("Debugger.setPauseOnExceptions", true)

/**
 * Changes return value in top frame. Available only at return break position.
 * @experimental
 */
export const setReturnValue = /*#__PURE__*/ command<[params: Protocol.Debugger.SetReturnValueRequest], void>(
  "Debugger.setReturnValue",
  true
)

/**
 * Live edit is no longer supported and this command always fails with a "no longer available" error.
 * @deprecated
 */
export const setScriptSource = /*#__PURE__*/ command<
  [params: Protocol.Debugger.SetScriptSourceRequest],
  Protocol.Debugger.SetScriptSourceResponse
>("Debugger.setScriptSource")

/** Makes page not interrupt on any pauses (breakpoint, exception, dom exception etc). */
export const setSkipAllPauses = /*#__PURE__*/ command<[params: Protocol.Debugger.SetSkipAllPausesRequest], void>(
  "Debugger.setSkipAllPauses",
  true
)

/**
 * Changes value of variable in a callframe. Object-based scopes are not supported and must be
 * mutated manually.
 */
export const setVariableValue = /*#__PURE__*/ command<[params: Protocol.Debugger.SetVariableValueRequest], void>(
  "Debugger.setVariableValue",
  true
)

/** Steps into the function call. */
export const stepInto = /*#__PURE__*/ command<[params?: Protocol.Debugger.StepIntoRequest], void>(
  "Debugger.stepInto",
  true
)

/** Steps out of the function call. */
export const stepOut = /*#__PURE__*/ command<[], void>("Debugger.stepOut", true)

/** Steps over the statement. */
export const stepOver = /*#__PURE__*/ command<[params?: Protocol.Debugger.StepOverRequest], void>(
  "Debugger.stepOver",
  true
)

/**
 * Fired when breakpoint is resolved to an actual script and location.
 * Deprecated in favor of `resolvedBreakpoints` in the `scriptParsed` event.
 * @deprecated
 */
export const breakpointResolved = /*#__PURE__*/ event<
  "Debugger.breakpointResolved",
  Protocol.Debugger.BreakpointResolvedEvent
>("Debugger.breakpointResolved")

/**
 * Fired when the virtual machine stopped on breakpoint or exception or any other stop criteria.
 *
 * Chrome waits for an answer: `Cdp.answer(Debugger.paused, …)`.
 */
export const paused = /*#__PURE__*/ question<"Debugger.paused", Protocol.Debugger.PausedEvent>("Debugger.paused")

/** Fired when the virtual machine resumed execution. */
export const resumed = /*#__PURE__*/ event<"Debugger.resumed", void>("Debugger.resumed")

/** Fired when virtual machine fails to parse the script. */
export const scriptFailedToParse = /*#__PURE__*/ event<
  "Debugger.scriptFailedToParse",
  Protocol.Debugger.ScriptFailedToParseEvent
>("Debugger.scriptFailedToParse")

/**
 * Fired when virtual machine parses script. This event is also fired for all known and uncollected
 * scripts upon enabling debugger.
 */
export const scriptParsed = /*#__PURE__*/ event<"Debugger.scriptParsed", Protocol.Debugger.ScriptParsedEvent>(
  "Debugger.scriptParsed"
)
