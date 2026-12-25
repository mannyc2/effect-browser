/**
 * A relay in front of a Chrome that understands what passes through it: it can lose, hold back or refuse single commands, replies
 * and events, as a far or a troubled browser does. For a connection that is slow or drops as a whole, see `relay` in `chrome.ts`.
 */
import { createHash } from "node:crypto"
import { type AddressInfo, createServer, type Socket } from "node:net"

/** One message of Chrome's protocol. `method` is a command's, a reply's or an event's. */
export interface Passing {
  readonly what: "command" | "reply" | "event"
  readonly method: string
  readonly params: any
}
/** What becomes of it: a number holds it back so many milliseconds, or until a promise is done. `refuse` is for commands. */
export type Fate = undefined | "lose" | number | Promise<unknown> | { readonly refuse: string } | {
  readonly change: any
}

export interface Meddler {
  readonly endpoint: string
  /** Decides about each message from now on, in place of the one before. */
  decide: (passing: Passing) => Fate
  /** The methods of the commands so far. */
  readonly commands: Array<string>
  readonly close: () => void
}

const frame = (text: string): Buffer => {
  const data = Buffer.from(text)
  const head = data.length < 126
    ? Buffer.from([0x81, data.length])
    : data.length < 65536
    ? Buffer.from([0x81, 126, data.length >> 8, data.length & 255])
    : Buffer.concat([
      Buffer.from([0x81, 127]),
      (() => {
        const size = Buffer.alloc(8)
        size.writeBigUInt64BE(BigInt(data.length))
        return size
      })()
    ])
  return Buffer.concat([head, data])
}

/** Gives the texts in what a WebSocket's client sends. */
const reader = (got: (text: string) => void, ended: () => void) => {
  let rest = Buffer.alloc(0)
  let parts: Array<Buffer> = []
  return (chunk: Buffer) => {
    rest = Buffer.concat([rest, chunk])
    for (;;) {
      if (rest.length < 2) return
      const code = rest[0]! & 15
      let size = rest[1]! & 127
      let at = 2
      if (size === 126) {
        if (rest.length < 4) return
        size = rest.readUInt16BE(2)
        at = 4
      } else if (size === 127) {
        if (rest.length < 10) return
        size = Number(rest.readBigUInt64BE(2))
        at = 10
      }
      if (rest.length < at + 4 + size) return
      const mask = rest.subarray(at, at + 4)
      const data = Buffer.from(rest.subarray(at + 4, at + 4 + size)).map((byte, i) => byte ^ mask[i % 4]!)
      const isLast = (rest[0]! & 128) !== 0
      rest = rest.subarray(at + 4 + size)
      if (code === 8) return ended()
      if (code > 2) continue
      parts.push(Buffer.from(data))
      if (!isLast) continue
      got(Buffer.concat(parts).toString("utf8"))
      parts = []
    }
  }
}

/** Give `close` to `test.after`. */
export const meddler = async (endpoint: string): Promise<Meddler> => {
  const open = new Set<() => void>()
  const serve = (client: Socket) => {
    client.setNoDelay(true)
    const chrome = new WebSocket(endpoint)
    const methods = new Map<number, string>()
    const waiting: Array<string> = []
    const close = () => {
      open.delete(close)
      client.destroy()
      if (chrome.readyState <= 1) chrome.close()
    }
    open.add(close)
    const answer = (text: string) => {
      if (!client.destroyed) client.write(frame(text))
    }
    const ask = (text: string) => {
      if (chrome.readyState === 0) waiting.push(text)
      else if (chrome.readyState === 1) chrome.send(text)
    }
    const pass = (text: string, message: any, fate: Fate, on: (text: string) => void) => {
      if (fate === undefined) on(text)
      else if (typeof fate === "number") setTimeout(on, fate, text)
      else if (fate instanceof Promise) void fate.then(() => on(text))
      else if (fate !== "lose" && "change" in fate) on(JSON.stringify({ ...message, params: fate.change }))
      else if (fate !== "lose") {
        answer(
          JSON.stringify({
            id: message.id,
            sessionId: message.sessionId,
            error: { code: -32000, message: fate.refuse }
          })
        )
      }
    }
    chrome.onopen = () => {
      for (const text of waiting.splice(0)) chrome.send(text)
    }
    chrome.onclose = close
    chrome.onerror = close
    chrome.onmessage = ({ data }) => {
      const text = String(data)
      const message = JSON.parse(text)
      const method = message.method ?? methods.get(message.id) ?? ""
      methods.delete(message.id)
      const what = message.method === undefined ? "reply" : "event"
      pass(text, message, self.decide({ what, method, params: message.params ?? message.result }), answer)
    }
    const read = reader((text) => {
      const message = JSON.parse(text)
      methods.set(message.id, message.method)
      self.commands.push(message.method)
      pass(text, message, self.decide({ what: "command", method: message.method, params: message.params }), ask)
    }, close)
    let head = Buffer.alloc(0)
    let isOpen = false
    client.on("error", close)
    client.on("close", close)
    client.on("data", (chunk: Buffer) => {
      if (isOpen) return read(chunk)
      head = Buffer.concat([head, chunk])
      const end = head.indexOf("\r\n\r\n")
      if (end < 0) return
      const [, key = ""] = /sec-websocket-key: *(\S+)/i.exec(head.toString("latin1")) ?? []
      const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64")
      client.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
      )
      isOpen = true
      read(head.subarray(end + 4))
    })
  }
  const server = createServer(serve)
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()))
  const { port } = server.address() as AddressInfo
  const self: Meddler = {
    endpoint: `ws://127.0.0.1:${port}${new URL(endpoint).pathname}`,
    decide: () => undefined,
    commands: [],
    close: () => {
      for (const close of open) close()
      server.close()
    }
  }
  return self
}

/** Sends one command of Chrome's protocol from beside the library, as another program connected to the same Chrome does. */
export const tellChrome = (endpoint: string, method: string, params: object = {}): Promise<any> =>
  new Promise((done, fail) => {
    const socket = new WebSocket(endpoint)
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method, params }))
    socket.onerror = () => fail(new Error(`no answer to ${method}`))
    socket.onmessage = ({ data }) => {
      const { error, id, result } = JSON.parse(String(data))
      if (id !== 1) return
      socket.close()
      if (error === undefined) done(result)
      else fail(new Error(`${method}: ${error.message}`))
    }
  })
