/** Addresses as others may see them: without the passwords, tokens and codes that some of them carry. */
import * as Array from "effect/Array"
import { identity } from "effect/Function"
import * as Url from "effect/http/Url"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import * as String from "effect/String"

/** Kinds of code and key that sign someone in, or sign a request. Of others, such as a zip code, nothing is hidden. */
const kinds =
  "auth|api|access|private|signing|client|encryption|licen[cs]e|session|master|app|device|verif(y|ication)|" +
  "confirm(ation)?|activat(e|ion)|reset|recovery|login|security|magic|onetime|mfa|2fa|sms|email|oob"
/** Names of parameters that hold a secret, in small letters and without signs. */
const secret = /*#__PURE__*/ new RegExp(
  "secret|passw|passcode|passphrase|signature|credential|assertion|verifier|bearer|jwt|hmac|sess(ion)?id|" +
    `saml(response|art)|(${kinds})(code|key)$|(token(hash|value|key|v?\\d+)?|sig|otp|pwd|authorization|^auth|^pass)$`
)
/** Names that as often hold something harmless, as a stock's code. What a machine made up is long, of letters and digits. */
const perhaps = /^(code|key|session|sid|ticket)$/
const isSecret = (name: string, value: string): boolean => {
  const bare = String.toLowerCase(String.replace(name, /%[\da-f]{2}|[^a-z\d]/gi, ""))
  return value !== "" && (secret.test(bare) || /^otp|[^a-z]otp|O[Tt][Pp]/.test(name) || /^eyJ[\w-]+\./.test(value) ||
    perhaps.test(bare) && value.length >= 16 && /\d/.test(value) && /[a-z]/i.test(value))
}
const withhold = (address: string, between: RegExp, parameter: RegExp): string =>
  Array.join(
    Array.map(String.split(address, between), (part) => {
      const [, start = "", name = "", value = ""] = parameter.exec(part) ?? []
      return isSecret(name, value) ? `${start}<redacted>` : part
    }),
    ""
  )

/** An address without what is secret in it, for words and for data that leaves the program. */
export const withoutSecrets = (address: string): string => {
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(address)) return address
  const own = withhold(String.replace(address, /\/\/[^/?#]*@/, "//"), /([?&#;])/, /^(([^=/]*)=)(.*)$/s)
  // An address may hold another, such as where to go on to after signing in.
  return withhold(own, /([?&#;]|%(?:3f|26|23))/i, /^((.*?)%3d)(.*)$/is)
}

/** An address as a browser writes it. What is none stays as it is. */
export const normal = (address: string): string =>
  Result.match(Url.fromString(address), { onFailure: () => address, onSuccess: ({ href }) => href })

/** A text that a program has whole. Encoded, as for a file or a model, it goes without what is secret in it. */
const leavingOut = (encode: (text: string) => string): Schema.Codec<string> =>
  Schema.String.pipe(
    Schema.decodeTo(Schema.String, SchemaTransformation.transform({ decode: identity<string>, encode }))
  )
export const Address = /*#__PURE__*/ leavingOut(withoutSecrets)
/** What a page says, with addresses among the words. */
export const Words = /*#__PURE__*/ leavingOut((words) =>
  Array.join(Array.map(String.split(words, /([a-z][a-z\d+.-]{1,15}:\/\/[^\s"'<>]+)/i), withoutSecrets), "")
)
/** What a dialog got. Nothing says whether a text is a secret, such as a password. */
export const Given = /*#__PURE__*/ leavingOut((given) => /^(true|false)$/.test(given) ? given : "<redacted>")
