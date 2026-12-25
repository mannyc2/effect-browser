/** A model that plays a script: each step sees what the last tool said, and says what to do next. */
import * as LanguageModel from "effect/ai/LanguageModel"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Stream from "effect/Stream"
import * as String from "effect/String"

export interface Step {
  readonly tool: string
  readonly params: (last: string) => Readonly<Record<string, unknown>>
}

/** The ref, in what a tool said, of the control whose words match, or that comes after words that do. */
export const ref = (text: string, pattern: RegExp): string => {
  const line = Array.findFirst(String.split(text, "\n"), (line) => pattern.test(line))
  const controls = Option.match(line, {
    onNone: () => [],
    onSome: (line) =>
      Array.map(Array.fromIterable(String.matchAll(line, /\[(e\d+) ([^\]]*)\]/g)), ([, ref = "", words = ""], i) => ({
        ref,
        words,
        before: String.split(line, "[")[i] ?? ""
      }))
  })
  const found = Array.findFirst(controls, ({ before, words }) => pattern.test(words) || pattern.test(before))
  return Option.match(found, { onNone: () => `nothing that matches ${pattern.source}`, onSome: ({ ref }) => ref })
}

const usage = { inputTokens: {}, outputTokens: {} }
const inWords = (value: unknown) => Predicate.isString(value) ? value : Formatter.formatJson(value)

/** `log` gets each call as `-> tool {…}`, and each answer as `<- words`. */
export const play = (
  steps: ReadonlyArray<Step>,
  answer: unknown,
  log: (line: string) => void
): Layer.Layer<LanguageModel.LanguageModel> => {
  let step = 0
  return Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: () => Effect.succeed([{ type: "text", text: inWords(answer) }]),
      streamText: ({ prompt }) => {
        const results = Array.flatMap(prompt.content, ({ content, role }) => role === "tool" ? content : [])
        const seen = Option.match(Array.last(results), {
          onNone: () => "",
          onSome: (part) => part.type === "tool-result" ? inWords(part.result) : ""
        })
        if (seen !== "") log(`<- ${seen}`)
        const next = steps[step++]
        if (next === undefined) {
          return Stream.make(
            { type: "text-start", id: "t" },
            { type: "text-delta", id: "t", delta: "Done." },
            { type: "text-end", id: "t" },
            { type: "finish", reason: "stop", usage }
          )
        }
        const params = next.params(seen)
        log(`-> ${next.tool} ${Formatter.formatJson(params)}`)
        return Stream.make(
          { type: "tool-call", id: `${step}`, name: next.tool, params, providerExecuted: false },
          { type: "finish", reason: "tool-calls", usage }
        )
      }
    })
  )
}
