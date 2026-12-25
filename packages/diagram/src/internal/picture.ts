/**
 * What a film lays over the page. These functions run in the page's world and are sent there as source, so each has
 * only its arguments and the page's globals.
 */

/** Where the window is on the document, and how large it is. */
export const view = () => ({ x: scrollX, y: scrollY, width: innerWidth, height: innerHeight })

/** Lays a picture over the page in place of the last, and puts the page where the film has scrolled it. */
export const draw = (svg: string, top: number) => {
  const name = "effect-browser-film"
  let layer = document.querySelector<HTMLElement>(name)
  if (layer === null) {
    layer = document.documentElement.appendChild(document.createElement(name))
    layer.style.cssText = "all:initial;display:block;position:fixed;inset:0;width:100%;height:100%;overflow:hidden;" +
      "pointer-events:none;z-index:2147483647"
    layer.popover = "manual"
    // Outlines don't look into a closed root, so a plan never takes the picture for a part of the page.
    Reflect.set(layer, name, layer.attachShadow({ mode: "closed" }))
  }
  const root: ShadowRoot = Reflect.get(layer, name)
  root.innerHTML = svg
  // A page may forbid the styles that are written into it, but not those that a script makes.
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(Array.from(root.querySelectorAll("style"), ({ textContent }) => textContent).join("\n"))
  root.adoptedStyleSheets = [sheet]
  // The last to come is on top, also of a dialog that the page has opened since. A test's page has no such layers.
  layer.hidePopover?.()
  layer.showPopover?.()
  scrollTo({ left: 0, top, behavior: "instant" })
  return { x: scrollX, y: scrollY, width: innerWidth, height: innerHeight }
}

/** Takes the picture away. */
export const clear = () => document.querySelector("effect-browser-film")?.remove()

/** A font's file, in base64, as a document takes it. */
export type Font = Readonly<Record<"family" | "file" | "style" | "weight", string>>
/** Gives a document fonts. The picture can't bring its own: in a shadow root, `@font-face` does nothing. */
export const addFonts = (fonts: ReadonlyArray<Font>) => {
  for (const { family, file, style, weight } of fonts) {
    document.fonts.add(new FontFace(family, Uint8Array.from(atob(file), (c) => c.charCodeAt(0)), { style, weight }))
  }
}
