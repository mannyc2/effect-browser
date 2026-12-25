/** What our script in a page can do, and what it gives: plain data, as it crosses from the page to here. */
import type { Box, Point } from "../page/outlineTypes.ts"
import type { Glimpse, Mirrored } from "../page/tree.ts"

/** What an element is asked to be able to do. `type` is to have the cursor while a space or a line break is typed. */
export type Ability = "show" | "click" | "drag" | "fill" | "select" | "type"

/**
 * Where an element can take an input, or why it can't. Also whether the pointer sent to one before has come, and whether a
 * press there takes the cursor out of a field.
 */
export type Placed = { readonly box: Box; readonly came: boolean; readonly leaves: boolean } | {
  readonly because: "moving" | "hidden" | "disabled" | "covered" | "wrong kind"
  readonly by?: string
}

/**
 * What became of an input: it came to the page, or the page has heard nothing of it. A press that `strayed` would have got to
 * another element than the one it is for, so our script kept it from the page. One was `cut` where the page put another
 * element in place of what is pressed before it was let go, as no click comes of that. A text was `erased` where the page put
 * an empty field in place of the one that got it.
 */
export type Arrival = "came" | "lost" | "strayed" | "cut" | "erased"

/** The part of the window that a picture shows, in whole CSS pixels, and how many of the screen's each of those has. */
export interface View {
  readonly box: Box
  readonly ratio: number
}

/** What a document shows, and the number of the last element named so far. */
export interface Seen {
  readonly url: string
  readonly title: string
  readonly root: Mirrored | undefined
  readonly last: number
  /** The number of this reading in the document. */
  readonly reading: number
  /** What came in the last seconds and is gone. */
  readonly glimpses: ReadonlyArray<Glimpse<Mirrored, string>>
}

/** The script in a document. Elements that it names itself are numbered from `last` on. */
export interface World {
  readonly element: (ref: string) => Element | undefined
  /** Why an element can't take an input at all, wherever it is. */
  readonly unfit: (ref: string, can: Ability) => "wrong kind" | "disabled" | undefined
  readonly read: (last: number) => Seen
  /**
   * Waits until the element can take the input, in view, and says where it is. Once the pointer `isThere`, it only has to be
   * there still, not to hold still.
   */
  readonly place: (ref: string, can: Ability, patience: number, isThere: boolean) => Promise<Placed>
  /**
   * Puts the cursor in a field, with all that it holds selected, so that a text can go there, or says that its value has to
   * be set. Any `other` element is left as it is, and is of the `wrong kind` if no field has the cursor by the press on it. A
   * field is `gone` where the page has taken it away, or the cursor from it.
   */
  readonly focus: (ref: string, secret: boolean) => "text" | "value" | "other" | "wrong kind" | "gone"
  /**
   * Waits until the page has dealt with a letter, and says where the rest of a text goes: the cursor `stays` where it is and
   * there is room for so many more, or it `moves`, as in a row of boxes for one digit each. The field may also be `gone`, and
   * the letter with it.
   */
  readonly rest: (left: number) => Promise<"stays" | "moves" | "gone">
  /** What is typed until the next act is a secret, whichever fields the page has it go to. */
  readonly conceal: () => void
  /** Sets the value of a field, or leaves it and gives one of the form that it takes. */
  readonly set: (ref: string, value: string) => string | undefined
  readonly clear: () => void
  /** Chooses options by their labels, or gives the labels there are. */
  readonly choose: (ref: string, labels: ReadonlyArray<string>) => ReadonlyArray<string> | undefined
  /** The innermost element at a point. Outside of the window there is none. */
  readonly at: (x: number, y: number, last: number) => string | undefined
  /**
   * Looks out for a press at a point, and says whether what `at` found there last is there still, as nothing else may get the
   * press. `isShort` says that it is let go at once.
   */
  readonly arm: (x: number, y: number, isShort: boolean) => boolean
  /**
   * Where a wheel turns the page, and not a part of it that scrolls by itself. Where the page as a whole doesn't scroll, that
   * is its middle, as the main part mostly is there.
   */
  readonly wheelAt: () => Point
  readonly focused: (last: number) => string | undefined
  /** Waits until nothing new has shown for this long, or three times as long where text only changes in place. */
  readonly quiet: (ms: number) => Promise<void>
  /** Waits for two frames, and says what became of the last input. */
  readonly painted: () => Promise<Arrival>
  /** What of an element is in the window, once it has been brought into view, or what of a box is, or all of the window. */
  readonly view: (part?: string | Box) => View | "gone" | "hidden"
  /** Cuts a box out of a JPEG of the whole window, in base64, and gives each CSS pixel of it this many of the new one. */
  readonly cut: (picture: string, box: Box, scale: number) => Promise<string>
}
