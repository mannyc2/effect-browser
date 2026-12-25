/**
 * Says what a picture is to show, and cuts it out of a picture of the whole window. Chrome could cut it too, but every other
 * picture taken meanwhile then shows the part as well, and one lost on the way spoils all that come after it. Sent as
 * source, so it uses nothing from outside itself.
 */
import type { Box } from "../page/outlineTypes.ts"
import type { World } from "./documentTypes.ts"
import type { Parts } from "./parts.ts"

export const see = ({ boxOf, drawnBy, element }: Parts): Pick<World, "view" | "cut"> => {
  const shown = (ref: string): Box | undefined => {
    const e = element(ref)
    if (!e?.isConnected) return undefined
    const by = drawnBy(e)
    by.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" })
    return boxOf(by)
  }
  return {
    view: (part) => {
      const all = { x: 0, y: 0, width: innerWidth, height: innerHeight }
      const asked = typeof part === "string" ? shown(part) : part ?? all
      if (!asked) return "gone"
      const [x, y] = [Math.max(Math.floor(asked.x), 0), Math.max(Math.floor(asked.y), 0)]
      const width = Math.min(Math.ceil(asked.x + asked.width), innerWidth) - x
      const height = Math.min(Math.ceil(asked.y + asked.height), innerHeight) - y
      const isSeen = asked.width > 0 && asked.height > 0 && width > 0 && height > 0
      const ratio = devicePixelRatio * (visualViewport?.scale ?? 1)
      return isSeen ? { box: { x, y, width, height }, ratio } : "hidden"
    },
    cut: async (picture, { height, width, x, y }, scale) => {
      const all = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (c) => c.charCodeAt(0))]))
      const ratio = all.width / innerWidth
      // A page may be an image or a feed, whose own document makes no canvas.
      const canvas = document.implementation.createHTMLDocument().createElement("canvas")
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      const context = canvas.getContext("2d")
      if (context) context.imageSmoothingQuality = "high"
      context?.drawImage(all, x * ratio, y * ratio, width * ratio, height * ratio, 0, 0, canvas.width, canvas.height)
      const url = canvas.toDataURL("image/jpeg", 0.8)
      return url.slice(url.indexOf(",") + 1)
    }
  }
}
