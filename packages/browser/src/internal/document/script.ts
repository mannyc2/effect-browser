/** Our script as source, and calls of it. */
import * as Array from "effect/Array"
import * as Formatter from "effect/Formatter"
import { call } from "../page/source.ts"
import type { World } from "./documentTypes.ts"
import { facts } from "./facts.ts"
import { glimpse } from "./glimpse.ts"
import { hear } from "./hear.ts"
import { install } from "./install.ts"
import { mirror } from "./mirror.ts"
import { parts } from "./parts.ts"
import { reach } from "./reach.ts"
import { see } from "./see.ts"
import { makeWorld } from "./world.ts"

/** The name of the script in a document. That of the world that it has there begins so. */
export const name = "effectBrowser"

/** The script. It calls the function of the page named `notice` after each change, where there is one. */
export const source = (notice: string): string =>
  call(install, name, makeWorld, notice, parts, facts, mirror, glimpse, hear, reach, see)

/** A call of one of its functions, to run where the script is. */
export const ask = <K extends keyof World>(method: K, ...args: Parameters<World[K]>): string =>
  `${name}.${method}(${Array.join(Array.map(args, (arg) => Formatter.formatJson(arg)), ", ")})`
