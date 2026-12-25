// @effect-diagnostics extendsNativeError:off
/**
 * What a program does with a browser, in plain words that both libraries can be driven by. Two versions implement it: `old.ts`
 * over effect-agent-browserbase's public API and `new.ts` over this repository's. No Effect shows here, as each library
 * brings a version of its own.
 */

/** What a program looks for. Every rule given must hold. A string is the whole name, label or text; `testId` is `data-testid`. */
export interface Query {
  readonly role?: string
  readonly name?: string | RegExp
  readonly text?: string | RegExp
  readonly label?: string | RegExp
  readonly testId?: string
}
export interface Point {
  readonly x: number
  readonly y: number
}
export interface Box extends Point {
  readonly width: number
  readonly height: number
}
/** One element as `find` gave it, to act on later. `handle` is the library's own way to name it. */
export interface Found {
  readonly role: string
  readonly name: string
  readonly value: string | undefined
  readonly checked: boolean | undefined
  readonly box: Box
  readonly inView: boolean
  readonly handle: unknown
}
/** A string is a control's or a link's name: the only one that has it. */
export type Target = string | Query | Point | Found

export const isPoint = (target: Target): target is Point =>
  typeof target === "object" && "x" in target && !("handle" in target)
export const isFound = (target: Target): target is Found => typeof target === "object" && "handle" in target

/** Why something failed, in the words of neither library. */
export type Reason =
  | "not found"
  | "ambiguous"
  | "stale" // it was found before, and is on the page no more
  | "not usable" // hidden, covered, disabled or of another kind
  | "refused" // by a guard, or while a person has the browser
  | "not loaded"
  | "threw" // a script of the program's did, in the page
  | "page gone"
  | "crashed"
  | "browser lost"
  | "busy"
  | "timeout"
  | "invalid" // the program asked for something that makes no sense
  | "canceled"
  | "other"
export class Failure extends Error {
  readonly reason: Reason
  /** Whether the library says that the page may have noticed. */
  readonly sent: boolean
  /** The library's own error, whole. */
  readonly raw: unknown
  /** What is left of a walk that stopped, to go on with. */
  left: string | undefined
  constructor(reason: Reason, sent: boolean, message: string, raw: unknown) {
    super(message)
    this.name = "Failure"
    this.reason = reason
    this.sent = sent
    this.raw = raw
  }
}

/** Something under way. `cancel` interrupts it, and ends once its cleanup has. */
export interface Task<A> extends Promise<A> {
  readonly cancel: () => Promise<void>
}

/** What a guard is asked about. */
export interface Asked {
  readonly kind:
    | "goto"
    | "back"
    | "reload"
    | "click"
    | "hover"
    | "drag"
    | "fill"
    | "type"
    | "press"
    | "scroll"
    | "select"
    | "script"
  readonly role: string
  readonly name: string
  /** What is typed, or `undefined` for none. A secret reads as something without the secret in it. */
  readonly text: string | undefined
  /** Where a link leads, or a navigation goes. */
  readonly address: string | undefined
  readonly raw: unknown
}
export interface Request {
  readonly url: string
  readonly method: string
  readonly body: () => Promise<string>
}
export type Answer = "pass" | "block" | { readonly status?: number; readonly type?: string; readonly body: string }

export interface Options {
  readonly viewport?: { readonly width: number; readonly height: number }
  /** Milliseconds that input waits for its target. The old library doesn't wait, so its driver looks again and again. */
  readonly patience?: number
  /** `true` lets an act pass. A string refuses it, and says why. */
  readonly guard?: (asked: Asked) => Promise<true | string>
  /** `*` stands for any text. */
  readonly requests?: {
    readonly patterns: ReadonlyArray<string>
    readonly decide: (request: Request) => Promise<Answer>
  }
  /** Runs in every document before its own scripts. */
  readonly init?: ReadonlyArray<string>
  /** Acts as for viewers, with a pointer that travels and typing at a person's pace. */
  readonly presented?: boolean
  /** Goes to a Chrome that runs already, at this WebSocket address, instead of starting one. */
  readonly endpoint?: string
  /** Options that only one library has, for a behaviour that its `either` bridges. */
  readonly old?: Record<string, unknown>
}

export interface Page {
  readonly id: string
  readonly goto: (url: string) => Task<void>
  readonly back: () => Task<void>
  readonly reload: () => Task<void>
  readonly close: () => Task<void>
  readonly click: (
    target: Target,
    options?: { readonly button?: "left" | "right" | "middle"; readonly count?: number }
  ) => Task<void>
  readonly hover: (target: Target) => Task<void>
  readonly drag: (from: Target, to: Target) => Task<void>
  /** Puts the text in place of what the field holds. */
  readonly fill: (field: Target, text: string, options?: { readonly secret?: boolean }) => Task<void>
  /** Types where the cursor is. */
  readonly type: (text: string, options?: { readonly secret?: boolean }) => Task<void>
  readonly press: (keys: string) => Task<void>
  readonly select: (field: Target, ...options: ReadonlyArray<string>) => Task<void>
  readonly scroll: (by: { readonly x?: number; readonly y?: number; readonly over?: Target }) => Task<void>
  /** Everything that matches now, in the whole page. */
  readonly find: (query: Query) => Task<ReadonlyArray<Found>>
  /** Whether it came to be so in time: that something matches, or with `gone` that nothing does. */
  readonly waitFor: (query: Query, options?: { readonly within?: number; readonly gone?: boolean }) => Task<boolean>
  /** The whole page in words, as a model reads it. */
  readonly outline: () => Task<string>
  /** The text that shows. The old library reads the viewport unless told, so pages of a test fit in it. */
  readonly text: () => Task<string>
  readonly url: () => Task<string>
  readonly title: () => Task<string>
  /** Runs a function in the page. It is sent as source, so it sees only its argument and the page. */
  readonly evaluate: <A, B = undefined>(run: (arg: B) => A, arg?: B) => Task<Awaited<A>>
  readonly screenshot: (part?: Box) => Task<Shot>
  /** The library's own page. */
  readonly raw: any
}
export interface Shot {
  readonly type: string
  readonly data: Uint8Array
  /** When the page showed it, in milliseconds of the library's own clock. */
  readonly shownAt: number
}

export interface Browser {
  readonly page: Page
  readonly pages: () => Task<ReadonlyArray<Page>>
  readonly newPage: (url?: string) => Task<Page>
  /** Ends once the browser is lost. */
  readonly lost: Promise<void>
  /** Does `use` on a new tab, and gives what it did as a text to keep, to be done again without the program. */
  readonly record: (use: (page: Page) => Promise<unknown>) => Task<string>
  /**
   * Does it again from where the page is on, and gives the page where that ends. `texts` are what goes into each field, by its
   * name, and `address` is the one that went without its secret. A `Failure` has in `left` what wasn't done, for `replay` too.
   */
  readonly replay: (
    page: Page,
    kept: string,
    options?: {
      readonly texts?: Readonly<Record<string, string>>
      readonly address?: string
      /** What the old library is told besides. */
      readonly old?: Record<string, unknown>
    }
  ) => Task<Page>
  /** Runs `use` while no act of the program reaches any page, as when a person takes over. */
  readonly suspended: <A>(use: () => Promise<A>) => Task<A>
  /** The library's own browser, its modules by name, and a way to run its effects: on a page, if one is given. */
  readonly raw: any
  readonly lib: Record<string, any>
  readonly run: <A = any>(effect: unknown, on?: Page) => Task<A>
}

export interface Driver {
  readonly name: "old" | "new"
  /** A browser for as long as `use` runs. Rejects with a `Failure` if there can be none. */
  readonly open: <A>(options: Options, use: (browser: Browser) => Promise<A>) => Promise<A>
}
