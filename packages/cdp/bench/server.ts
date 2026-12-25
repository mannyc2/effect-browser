/** Answers commands as fast as it can, in place of a Chrome, whose own time would hide that of a client. */
const event = (n: number) =>
  `{"method":"Network.dataReceived","params":{"requestId":"1000.${n}","timestamp":${n},"dataLength":65536,"encodedDataLength":12345}}`
const big = "x".repeat(10_000_000)

const server = Bun.serve({
  port: 0,
  fetch: (request, server) => server.upgrade(request) ? undefined : new Response(null, { status: 426 }),
  websocket: {
    idleTimeout: 0,
    backpressureLimit: 1 << 30,
    maxPayloadLength: 1 << 26,
    message: (socket, message) => {
      const { id, params } = JSON.parse(String(message))
      const expression: string = params?.expression ?? ""
      const [, events = "0"] = /^(\d+) events$/.exec(expression) ?? []
      for (let n = 0; n < Number(events); n++) socket.send(event(n))
      const value = expression === "big"
        ? `{"type":"string","value":"${big}"}`
        : `{"type":"number","value":1,"description":"1"}`
      socket.send(`{"id":${id},"result":{"result":${value}}}`)
    }
  }
})
console.log(`ws://127.0.0.1:${server.port}`)
