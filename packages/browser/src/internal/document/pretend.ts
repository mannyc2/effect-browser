/**
 * Input to a made-up page, in as far as it matters without a picture, and where a link or a form of it leads. Sent as
 * source, so it uses nothing from outside itself.
 */
import type { World } from "./documentTypes.ts"

/** Where the last input leads. */
export interface Lead {
  readonly url: string
  readonly opensTab: boolean
}
export interface Pretend {
  readonly click: (ref: string, button: string, count: number) => void
  readonly hover: (ref: string) => void
  readonly drag: (from: string, to: string) => void
  readonly fill: (ref: string, text: string) => void
  readonly type: (text: string) => void
  readonly press: (key: string, isPlain: boolean) => void
  /** Where the last input leads, asked once. */
  readonly lead: () => Lead | undefined
}

export const pretend = (name: string, script: string): void => {
  const { element }: World = Reflect.get(globalThis, script)
  let lead: Lead | undefined
  const go = (url: string, target: string) => {
    lead = { url, opensTab: target === "_blank" }
  }
  const box = { x: 0, y: 0, width: 1, height: 1, top: 0, left: 0, right: 1, bottom: 1, toJSON: () => "" }
  Element.prototype.getBoundingClientRect = () => box
  Object.defineProperty(HTMLElement.prototype, "isContentEditable", {
    get(this: HTMLElement) {
      return this.closest("[contenteditable]") !== null
    }
  })

  const isForm = (target: EventTarget | null): target is HTMLFormElement =>
    target !== null && "localName" in target && target.localName === "form"
  const isElement = (target: EventTarget | null): target is HTMLElement => target !== null && "closest" in target
  const isField = (e: Element): e is HTMLInputElement => "value" in e
  addEventListener("click", (event) => {
    const link = isElement(event.target) ? event.target.closest<HTMLAnchorElement>("a[href]") : null
    if (event.defaultPrevented || !link) return
    event.preventDefault()
    go(link.href, link.target)
  })
  addEventListener("submit", (event) => {
    const form = event.target
    if (event.defaultPrevented || !isForm(form)) return
    event.preventDefault()
    const url = new URL(form.getAttribute("action") ?? "", location.href)
    if (form.method !== "post") {
      const fields = [...new FormData(form)].map((
        [key, value]
      ) => [key, typeof value === "string" ? value : value.name])
      url.search = String(new URLSearchParams(fields))
    }
    go(url.href, form.target)
  })

  const fire = (e: Element | undefined, type: string) =>
    e?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
  const enter = (e: Element, text: string) => {
    if (isElement(e)) e.focus()
    if (isField(e)) e.value = text
    else e.textContent = text
    fire(e, "input")
    fire(e, "change")
  }
  const type = (text: string) => {
    const e = document.activeElement
    if (e && e !== document.body) enter(e, `${isField(e) ? e.value : e.textContent}${text}`)
  }
  const own: Pretend = {
    type,
    click: (ref, button, count) => {
      const e = element(ref)
      if (!e || !isElement(e)) return
      e.focus()
      for (let i = 0; i < count; i++) {
        if (button === "left") e.click()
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
      if (e) enter(e, text)
    },
    press: (key, isPlain) => {
      const e = document.activeElement
      if (!e?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))) return
      if (key === "Enter" && isField(e) && e.localName === "input") e.form?.requestSubmit()
      else if (/^(Enter|Space)$/.test(key) && /^(a|button|input)$/.test(e.localName) && isElement(e)) e.click()
      else if (isPlain && key.length === 1) type(key)
    },
    lead: () => {
      const last = lead
      lead = undefined
      return last
    }
  }
  Reflect.set(globalThis, name, own)
}
