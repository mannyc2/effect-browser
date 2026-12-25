/** Stops a Node program at a line, reads what a variable holds there, and lets it go on. */
import { Cdp, Debugger, Runtime } from "@effect-browser/cdp"
import { Effect, Queue } from "effect"

/** For a program that was started with `node --inspect-brk`. */
export const valueAt = Effect.fnUntraced(function*(file: string, line: number, expression: string) {
  const pauses = yield* Cdp.hold(Debugger.paused)
  yield* Debugger.enable()
  const { breakpointId } = yield* Debugger.setBreakpointByUrl({ urlRegex: `${file}$`, lineNumber: line - 1 })
  yield* Runtime.runIfWaitingForDebugger()
  while (true) {
    const { callFrames, hitBreakpoints = [] } = yield* Queue.take(pauses)
    const [frame] = callFrames
    if (frame === undefined || !hitBreakpoints.includes(breakpointId)) {
      yield* Debugger.resume() // where `--inspect-brk` stops first
      continue
    }
    const { result } = yield* Debugger.evaluateOnCallFrame({ callFrameId: frame.callFrameId, expression })
    yield* Debugger.resume()
    return result.value
  }
}, Effect.scoped)
