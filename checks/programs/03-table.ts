import { Effect, Schema } from "effect"
import { Page } from "effect-browser"

const Prices = Schema.Array(Schema.Struct({ name: Schema.String, price: Schema.FiniteFromString }))

export const prices = Effect.gen(function*() {
  yield* Page.goto("https://shop.example/list")
  return yield* Page.evaluate(
    Prices,
    () =>
      Array.from(document.querySelectorAll<HTMLTableRowElement>("tbody tr"), (row) => ({
        name: row.cells[0]?.innerText,
        price: row.cells[1]?.innerText
      }))
  )
})
