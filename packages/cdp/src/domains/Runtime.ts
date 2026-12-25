/**
 * Runtime domain exposes JavaScript runtime by means of remote evaluation and mirror objects.
 * Evaluation results are returned as mirror object that expose object type, string representation
 * and unique identifier that can be used for further object reference. Original objects are
 * maintained in memory unless they are either explicitly released or are released along with the
 * other objects in their object group.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** Add handler to promise with given promise object id. */
export const awaitPromise = /*#__PURE__*/ command<
  [params: Protocol.Runtime.AwaitPromiseRequest],
  Protocol.Runtime.AwaitPromiseResponse
>("Runtime.awaitPromise")

/**
 * Calls function with given declaration on the given object. Object group of the result is
 * inherited from the target object.
 */
export const callFunctionOn = /*#__PURE__*/ command<
  [params: Protocol.Runtime.CallFunctionOnRequest],
  Protocol.Runtime.CallFunctionOnResponse
>("Runtime.callFunctionOn")

/** Compiles expression. */
export const compileScript = /*#__PURE__*/ command<
  [params: Protocol.Runtime.CompileScriptRequest],
  Protocol.Runtime.CompileScriptResponse
>("Runtime.compileScript")

/** Disables reporting of execution contexts creation. */
export const disable = /*#__PURE__*/ command<[], void>("Runtime.disable", true)

/** Discards collected exceptions and console API calls. */
export const discardConsoleEntries = /*#__PURE__*/ command<[], void>("Runtime.discardConsoleEntries", true)

/**
 * Enables reporting of execution contexts creation by means of `executionContextCreated` event.
 * When the reporting gets enabled the event will be sent immediately for each existing execution
 * context.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("Runtime.enable", { method: "Runtime.disable", params: {} }, true)

/** Evaluates expression on global object. */
export const evaluate = /*#__PURE__*/ command<
  [params: Protocol.Runtime.EvaluateRequest],
  Protocol.Runtime.EvaluateResponse
>("Runtime.evaluate")

/**
 * Returns the isolate id.
 * @experimental
 */
export const getIsolateId = /*#__PURE__*/ command<[], Protocol.Runtime.GetIsolateIdResponse>("Runtime.getIsolateId")

/**
 * Returns the JavaScript heap usage.
 * It is the total usage of the corresponding isolate not scoped to a particular Runtime.
 * @experimental
 */
export const getHeapUsage = /*#__PURE__*/ command<[], Protocol.Runtime.GetHeapUsageResponse>("Runtime.getHeapUsage")

/**
 * Returns properties of a given object. Object group of the result is inherited from the target
 * object.
 */
export const getProperties = /*#__PURE__*/ command<
  [params: Protocol.Runtime.GetPropertiesRequest],
  Protocol.Runtime.GetPropertiesResponse
>("Runtime.getProperties")

/** Returns all let, const and class variables from global scope. */
export const globalLexicalScopeNames = /*#__PURE__*/ command<
  [params?: Protocol.Runtime.GlobalLexicalScopeNamesRequest],
  Protocol.Runtime.GlobalLexicalScopeNamesResponse
>("Runtime.globalLexicalScopeNames")

export const queryObjects = /*#__PURE__*/ command<
  [params: Protocol.Runtime.QueryObjectsRequest],
  Protocol.Runtime.QueryObjectsResponse
>("Runtime.queryObjects")

/** Releases remote object with given id. */
export const releaseObject = /*#__PURE__*/ command<[params: Protocol.Runtime.ReleaseObjectRequest], void>(
  "Runtime.releaseObject",
  true
)

/** Releases all remote objects that belong to a given group. */
export const releaseObjectGroup = /*#__PURE__*/ command<[params: Protocol.Runtime.ReleaseObjectGroupRequest], void>(
  "Runtime.releaseObjectGroup",
  true
)

/** Tells inspected instance to run if it was waiting for debugger to attach. */
export const runIfWaitingForDebugger = /*#__PURE__*/ command<[], void>("Runtime.runIfWaitingForDebugger", true)

/** Runs script with given id in a given context. */
export const runScript = /*#__PURE__*/ command<
  [params: Protocol.Runtime.RunScriptRequest],
  Protocol.Runtime.RunScriptResponse
>("Runtime.runScript")

/** Enables or disables async call stacks tracking. */
export const setAsyncCallStackDepth = /*#__PURE__*/ command<
  [params: Protocol.Runtime.SetAsyncCallStackDepthRequest],
  void
>("Runtime.setAsyncCallStackDepth", true)

/** @experimental */
export const setCustomObjectFormatterEnabled = /*#__PURE__*/ command<
  [params: Protocol.Runtime.SetCustomObjectFormatterEnabledRequest],
  void
>("Runtime.setCustomObjectFormatterEnabled", true)

/** @experimental */
export const setMaxCallStackSizeToCapture = /*#__PURE__*/ command<
  [params: Protocol.Runtime.SetMaxCallStackSizeToCaptureRequest],
  void
>("Runtime.setMaxCallStackSizeToCapture", true)

/**
 * Terminate current or next JavaScript execution.
 * Will cancel the termination when the outer-most script execution ends.
 * @experimental
 */
export const terminateExecution = /*#__PURE__*/ command<[], void>("Runtime.terminateExecution", true)

/**
 * If executionContextId is empty, adds binding with the given name on the
 * global objects of all inspected contexts, including those created later,
 * bindings survive reloads.
 * Binding function takes exactly one argument, this argument should be string,
 * in case of any other input, function throws an exception.
 * Each binding function call produces Runtime.bindingCalled notification.
 */
export const addBinding = /*#__PURE__*/ command<[params: Protocol.Runtime.AddBindingRequest], void>(
  "Runtime.addBinding",
  true
)

/**
 * This method does not remove binding function from global object but
 * unsubscribes current runtime agent from Runtime.bindingCalled notifications.
 */
export const removeBinding = /*#__PURE__*/ command<[params: Protocol.Runtime.RemoveBindingRequest], void>(
  "Runtime.removeBinding",
  true
)

/**
 * This method tries to lookup and populate exception details for a
 * JavaScript Error object.
 * Note that the stackTrace portion of the resulting exceptionDetails will
 * only be populated if the Runtime domain was enabled at the time when the
 * Error was thrown.
 * @experimental
 */
export const getExceptionDetails = /*#__PURE__*/ command<
  [params: Protocol.Runtime.GetExceptionDetailsRequest],
  Protocol.Runtime.GetExceptionDetailsResponse
>("Runtime.getExceptionDetails")

/**
 * Notification is issued every time when binding is called.
 * @experimental
 */
export const bindingCalled = /*#__PURE__*/ event<"Runtime.bindingCalled", Protocol.Runtime.BindingCalledEvent>(
  "Runtime.bindingCalled"
)

/** Issued when console API was called. */
export const consoleAPICalled = /*#__PURE__*/ event<"Runtime.consoleAPICalled", Protocol.Runtime.ConsoleAPICalledEvent>(
  "Runtime.consoleAPICalled"
)

/** Issued when unhandled exception was revoked. */
export const exceptionRevoked = /*#__PURE__*/ event<"Runtime.exceptionRevoked", Protocol.Runtime.ExceptionRevokedEvent>(
  "Runtime.exceptionRevoked"
)

/** Issued when exception was thrown and unhandled. */
export const exceptionThrown = /*#__PURE__*/ event<"Runtime.exceptionThrown", Protocol.Runtime.ExceptionThrownEvent>(
  "Runtime.exceptionThrown"
)

/** Issued when new execution context is created. */
export const executionContextCreated = /*#__PURE__*/ event<
  "Runtime.executionContextCreated",
  Protocol.Runtime.ExecutionContextCreatedEvent
>("Runtime.executionContextCreated")

/** Issued when execution context is destroyed. */
export const executionContextDestroyed = /*#__PURE__*/ event<
  "Runtime.executionContextDestroyed",
  Protocol.Runtime.ExecutionContextDestroyedEvent
>("Runtime.executionContextDestroyed")

/** Issued when all executionContexts were cleared in browser */
export const executionContextsCleared = /*#__PURE__*/ event<"Runtime.executionContextsCleared", void>(
  "Runtime.executionContextsCleared"
)

/**
 * Issued when object should be inspected (for example, as a result of inspect() command line API
 * call).
 */
export const inspectRequested = /*#__PURE__*/ event<"Runtime.inspectRequested", Protocol.Runtime.InspectRequestedEvent>(
  "Runtime.inspectRequested"
)
