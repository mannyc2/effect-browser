import { Console, Stream } from "effect"
import { Locator, Page } from "effect-browser"

export const prices = Page.follow(Page.textOf(Locator.testId("price"))).pipe(
  Stream.runForEach((price) => Console.log(price))
)
