import { Console, Stream } from "effect"
import { Moment } from "effect-browser"
import { LanguageModel, Prompt } from "effect/ai"

export const narrate = Moment.every("5 seconds").pipe(
  Stream.map((moment) => Prompt.setSystem(Moment.toPrompt(moment), "Write a one-line caption of what just happened.")),
  Stream.mapEffect((prompt) => LanguageModel.generateText({ prompt })),
  Stream.runForEach((caption) => Console.log(caption.text))
)
