/** Texts as a person reads them. */
import * as Formatter from "effect/Formatter"
import * as String from "effect/String"

/** Without line breaks and doubled spaces, which a page doesn't show. */
export const tidy = (text: string): string => String.trim(String.replace(text, /\s+/g, " "))

export const cut = (text: string, length: number): string =>
  text.length > length ? `${String.slice(text, 0, length - 1)}…` : text

/** For a model, which has to know how much it doesn't see. */
export const limited = (text: string, maxLength: number): string =>
  text.length > maxLength
    ? `${String.slice(text, 0, maxLength)}\n… cut here, ${text.length - maxLength} characters more`
    : text

/** In quotes, with what would break out of them escaped. */
export const quoted = (text: string): string => Formatter.format(text)

/** A role with a name where there is one: `button "Send"`. */
export const titled = (role: string, name: string): string => name === "" ? role : `${role} ${quoted(name)}`
