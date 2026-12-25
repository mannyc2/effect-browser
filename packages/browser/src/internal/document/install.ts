/** Puts our script into a page. Sent as source, so it uses nothing from outside itself. */
import type { World } from "./documentTypes.ts"

/** Each document of a tab gets a script of its own. It sees into the frames of the same site, so they need none. */
export const install = <Parts extends ReadonlyArray<unknown>>(
  name: string,
  make: (...parts: Parts) => World,
  ...parts: Parts
): void => {
  if (window !== top || Reflect.has(globalThis, name)) return
  let made = document
  let world = make(...parts)
  // Chrome runs this only once in a new window that goes from its empty first page to one of the same site.
  Reflect.defineProperty(globalThis, name, {
    get: () => {
      if (made !== document) {
        made = document
        world = make(...parts)
      }
      return world
    }
  })
}
