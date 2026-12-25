/** A service in front of a Chrome, as a hosted browser has: it wants a path, a key, a user and a password each time. */
import { Effect } from "effect"
import { once } from "node:events"
import { type AddressInfo, connect, createServer, type Server } from "node:net"

/** The path, key, user and password it wants, as they are in its address. */
export const address = (port: number) => `http://ada:pa%20ss@127.0.0.1:${port}/chrome?token=a%2Fb`
const isKnown = (head: string) =>
  /^GET \/chrome\/\S+\?token=a%2Fb /.test(head) && head.includes(`Basic ${btoa("ada:pa ss")}\r\n`)

const answer = (status: string, body: string) =>
  `HTTP/1.1 ${status}\r\nconnection: close\r\ncontent-type: application/json\r\ncontent-length: ${body.length}\r\n\r\n${body}`
const portOf = (server: Server) => (server.address() as AddressInfo).port

/** Starts it in front of the Chrome at a port, and gives its own. */
export const service = (chrome: number) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      const server: Server = createServer((guest) => {
        let head = ""
        const hear = async (data: string | Buffer): Promise<void> => {
          head += data.toString()
          if (!head.endsWith("\r\n\r\n")) return
          guest.off("data", hear)
          if (!isKnown(head)) return void guest.end(answer("403 Forbidden", ""))
          const path = head.slice("GET /chrome".length, head.indexOf("?"))
          if (!/^upgrade: websocket/im.test(head)) {
            const own = `ws://127.0.0.1:${portOf(server)}/chrome`
            const text = await (await fetch(`http://127.0.0.1:${chrome}${path}`)).text()
            return void guest.end(answer("200 OK", text.replace(/ws:\/\/[^/]+/, own)))
          }
          const inside = connect(chrome, "127.0.0.1")
          inside.on("error", () => guest.destroy())
          guest.on("close", () => inside.destroy())
          inside.write(head.replace(/^GET \S+/, `GET ${path}`))
          guest.pipe(inside).pipe(guest)
        }
        guest.on("data", hear)
        guest.on("error", () => guest.destroy())
      }).listen(0, "127.0.0.1")
      await once(server, "listening")
      return server
    }),
    (server) => Effect.sync(() => server.close())
  ).pipe(Effect.map(portOf))
