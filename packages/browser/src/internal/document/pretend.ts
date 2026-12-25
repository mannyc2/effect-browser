/**
 * Input to a made-up page, in as far as it matters without a picture, and where a link or a form of it leads. Sent as
 * source, so it uses nothing from outside itself.
 */
import type { World } from "./documentTypes.ts"
import type { facts, Sending } from "./facts.ts"
import type { keyboard, KeyEvent } from "./keyboard.ts"
import type { parts } from "./parts.ts"

/** Where the last input leads, with what a form posts there, or what Chrome would do with it and a test's browser can't. */
export type Lead =
  | { readonly url: string; readonly opensTab: boolean; readonly body?: string }
  | { readonly cannot: string }
export interface Pretend {
  readonly click: (ref: string, button: string, count: number) => void
  readonly hover: (ref: string) => void
  readonly drag: (from: string, to: string) => void
  readonly fill: (ref: string, text: string) => void
  /** Writes a text into the field that has the cursor. */
  readonly type: (text: string) => void
  readonly key: (event: KeyEvent) => void
  /** Where the last input leads, asked once. */
  readonly lead: () => Lead | undefined
}

export const pretend = (
  name: string,
  script: string,
  makeParts: typeof parts,
  makeFacts: typeof facts,
  makeKeyboard: typeof keyboard
): void => {
  const world: World = Reflect.get(globalThis, script)
  const { element } = world
  const own = makeParts()
  const { is, isInput } = own
  const known = makeFacts(own)
  const { addressFor, isOn, isSender, propsOf, told } = known
  let lead: Lead | undefined
  const cannot = (what: string) => {
    lead = { cannot: what }
  }
  const go = (url: string, target: string, body?: string) => {
    lead = { url, opensTab: !/^(_self|_top|_parent)?$/i.test(target), ...(body !== undefined && { body }) }
  }
  const fire = (e: Element | undefined, type: string) => {
    e?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
  }
  const { fill, key, point, type } = makeKeyboard(own, known, world, { cannot, fire })

  const box = { x: 0, y: 0, width: 1, height: 1, top: 0, left: 0, right: 1, bottom: 1, toJSON: () => "" }
  Element.prototype.getBoundingClientRect = () => box
  Object.defineProperty(HTMLElement.prototype, "isContentEditable", {
    get(this: HTMLElement) {
      const nearest = this.closest("[contenteditable]")
      return nearest !== null && nearest.getAttribute("contenteditable") !== "false"
    }
  })

  /** What a form sends, in order: what its fields hold, but for those that are off or have no name, and the button's own. */
  const sentBy = ({ by, form }: Sending): Array<[string, string]> => {
    const all = [...document.querySelectorAll("button, input, select, textarea")]
    return all.flatMap((e): Array<[string, string]> => {
      if (!is(e, "button", "input", "select", "textarea") || e.form !== form || !isOn(e)) return []
      const isButton = is(e, "button") || isInput(e, /^(button|submit|reset|image)$/)
      const isOut = isButton ? e !== by : isInput(e, /^(checkbox|radio)$/) && !e.checked
      if (isOut || e.closest("datalist")) return []
      const name = e.getAttribute("name") ?? ""
      // A picture sends where on it the press was.
      if (isInput(e, /^image$/)) return ["x", "y"].map((side) => [name === "" ? side : `${name}.${side}`, "0"])
      if (name === "") return []
      const chosen: ReadonlyArray<Element & { readonly value: string }> = is(e, "select")
        ? [...e.options].filter(({ selected }) => selected)
        : [e]
      const values = chosen.filter((option) => !option.closest("option[disabled], optgroup[disabled]"))
      return values.map(({ value }) => [name, value.replace(/\r\n?|\n/g, "\r\n")])
    })
  }
  const send = (sending: Sending) => {
    const { by, form } = sending
    const to = addressFor(sending)
    if (to === undefined) return form.closest("dialog")?.close(by?.getAttribute("value") ?? undefined)
    const sent = String(new URLSearchParams(sentBy(sending)))
    const target = told(sending, "target")
    const kind = told(sending, "enctype")
    if (!/^post$/i.test(told(sending, "method"))) {
      const [, base = "", fragment = ""] = /^([^?#]*)[^#]*(.*)$/s.exec(to) ?? []
      go(`${base}?${sent}${fragment}`, target)
    } else if (/^(multipart\/form-data|text\/plain)$/i.test(kind)) cannot(`send a form as ${kind}`)
    else go(to, target, sent)
  }
  addEventListener("click", (event) => {
    const e = event.target
    if (event.defaultPrevented || !(e instanceof Element)) return
    const link = e.closest("a[href], area[href]")
    if (is(link, "a", "area")) {
      event.preventDefault()
      const { leadsTo = "" } = propsOf(link)
      // A page's own scripts don't run here.
      if (!/^javascript:/i.test(leadsTo)) go(leadsTo, link.getAttribute("target") ?? "")
    } else if (isInput(e, /^image$/)) e.form?.requestSubmit(e)
  })
  addEventListener("submit", (event) => {
    const { target } = event
    const submitter = "submitter" in event && event.submitter instanceof HTMLElement ? event.submitter : undefined
    if (event.defaultPrevented || !(target instanceof HTMLFormElement)) return
    event.preventDefault()
    send({ form: target, ...(submitter && isSender(submitter) && { by: submitter }) })
  })

  const made: Pretend = {
    click: (ref, button, count) => {
      const e = element(ref)
      if (!e) return
      point(e, count)
      for (let i = 0; i < count; i++) {
        if (button === "left") fire(e, "click")
        else fire(e, button === "right" ? "contextmenu" : "auxclick")
      }
      if (count === 2) fire(e, "dblclick")
    },
    hover: (ref) => {
      fire(element(ref), "mouseover")
    },
    drag: (from, to) => {
      fire(element(from), "dragstart")
      fire(element(to), "drop")
    },
    fill: (ref, text) => {
      const e = element(ref)
      if (e) fill(e, text)
    },
    type,
    key,
    lead: () => {
      const last = lead
      lead = undefined
      return last
    }
  }
  Reflect.set(globalThis, name, made)
}
