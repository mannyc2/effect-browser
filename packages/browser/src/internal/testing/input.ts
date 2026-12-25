/** Does acts in a made-up page. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { NotFound, NotUsable, type Reason } from "../../PageError.ts"
import type { Ability } from "../document/documentTypes.ts"
import { Act } from "../page/actTypes.ts"
import * as Keys from "../page/keys.ts"
import type { Element } from "../page/outlineTypes.ts"
import type { Doing } from "../page/performing.ts"
import { quoted, titled } from "../page/text.ts"
import { Held } from "../page/turns.ts"
import type { Document } from "./document.ts"
import type { Visits } from "./visits.ts"

const written = (text: string | Redacted.Redacted) => Redacted.isRedacted(text) ? Redacted.value(text) : text

export const make = ({ ask, does }: Document, { back, reload, visit }: Visits): Doing["carryOut"] => {
  const canTake = ({ name, ref, role }: Element, can: Ability): Effect.Effect<void, Reason> => {
    const because = ask("unfit", ref, can)
    return because === undefined
      ? Effect.void
      : Effect.fail(new NotUsable({ target: titled(role, name), because }))
  }
  const hold = (keys: ReadonlyArray<string>, held: ReadonlyArray<string>) =>
    Keys.hold((event) => does("key", event), keys, held)(Effect.void)

  return Effect.fnUntraced(function*(act, _, reached) {
    /** Input to an element, which it has to be able to take. */
    const input = (element: Element, can: Ability, run: Effect.Effect<void, Reason>) =>
      canTake(element, can).pipe(Effect.andThen(reached), Effect.andThen(run))
    yield* Act.match(act, {
      Goto: ({ to }) => Effect.andThen(visit(to), reached),
      Back: () => back(reached),
      Reload: () => Effect.andThen(reached, reload),
      Click: ({ button, count, element }) => input(element, "click", does("click", element.ref, button, count)),
      Hover: ({ element }) => input(element, "click", does("hover", element.ref)),
      Drag: ({ element, to }) => input(element, "click", does("drag", element.ref, to.ref)),
      Fill: ({ element, text }) =>
        input(
          element,
          "fill",
          Effect.flatMap(does("fill", element.ref, written(text)), () => {
            const isValue = ask("focus", element.ref, Redacted.isRedacted(text)) === "value"
            const by = isValue ? ask("set", element.ref, written(text)) : undefined
            if (by === undefined) return Effect.void
            return Effect.fail(new NotUsable({ target: titled(element.role, element.name), because: "wrong kind", by }))
          })
        ),
      Type: ({ element, text }) => {
        const unfit = ask("unfit", element.ref, "fill")
        // Where no field has the cursor, the page hears each key.
        const type = unfit === undefined
          ? does("type", written(text))
          : Effect.forEach(written(text), (letter) => hold([letter === "\n" ? "Enter" : letter], []), {
            concurrency: 1,
            discard: true
          })
        if (unfit === "disabled") return input(element, "fill", type)
        return /[ \n]/.test(written(text)) ? input(element, "type", type) : Effect.andThen(reached, type)
      },
      Press: ({ keys }) =>
        Effect.flatMap(Effect.zip(Keys.chord(keys), Held), ([all, held]) => Effect.andThen(reached, hold(all, held))),
      Scroll: () => reached,
      Select: Effect.fnUntraced(function*({ element, options }) {
        yield* canTake(element, "select")
        yield* reached
        const labels = ask("choose", element.ref, options)
        if (labels === undefined) return
        const target = `the option ${Array.join(Array.map(options, quoted), ", ")}`
        return yield* new NotFound({ target, closest: labels })
      })
    })
  })
}
