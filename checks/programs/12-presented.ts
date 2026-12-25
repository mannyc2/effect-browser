import type { Redacted } from "effect"
import { Presentation } from "effect-browser"
import { signIn } from "./02-sign-in.ts"

export const watched = (password: Redacted.Redacted<string>) => signIn(password).pipe(Presentation.perform)
