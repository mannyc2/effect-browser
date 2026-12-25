# @effect-browser/human-strokes

Pointer paths recorded from people, for the presentations of [effect-browser](https://github.com/mannyc2/effect-browser), whose
README is the manual:

```ts
import { HumanStrokes } from "@effect-browser/human-strokes"
import { Effect } from "effect"
import { Presentation } from "effect-browser"

const shown = program.pipe(
  Presentation.perform,
  Effect.provideService(Presentation.Path, Presentation.drawn(HumanStrokes.path)) // without `drawn` no pointer shows
)
```

For each way the pointer goes, `HumanStrokes.path` picks one of the 30 recorded strokes that come nearest in length, and turns
and scales it to fit. It takes as long as the person took, 2 seconds at most, even where a slow page can't follow every step,
and it stays in the window. A way of less than 30 pixels is one of the shortest strokes made smaller. The 507 strokes are part
of the module, 40 KB of it when compressed, so nothing is read or fetched.

The code is under the MIT license. The strokes are from the
[BOUN Mouse Dynamics Dataset](https://doi.org/10.17632/w6cxr8yc7p.2), version 2, by Metehan Yıldırım, Arjen Aykan Kılıç and Emin
Anarım, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). They were selected and thinned out: `LICENSE-data` says
how.
