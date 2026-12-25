/** Talks to the MCP server program as any client does: lines of JSON over its standard input and output. */
declare const Bun: any
const site = Bun.serve({
  port: 0,
  fetch: (request: Request) =>
    new Response(
      new URL(request.url).pathname === "/"
        ? `<title>Local</title><h1>Hello</h1><button onclick="document.title='Pressed'; this.textContent='Done'">Press me</button>`
        : "",
      { headers: { "content-type": "text/html" } }
    )
})
const child = Bun.spawn(["bun", "programs/07-mcp.ts"], {
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
  env: { ...process.env }
})
const waiting = new Map<number, (message: any) => void>()
void (async () => {
  let rest = ""
  for await (const chunk of child.stdout) {
    rest += new TextDecoder().decode(chunk)
    const lines = rest.split("\n")
    rest = lines.pop()!
    for (const line of lines) {
      if (!line.trim()) continue
      const message = JSON.parse(line)
      waiting.get(message.id)?.(message)
    }
  }
})()
let id = 0
const ask = (method: string, params: object) =>
  new Promise<any>((resolve, reject) => {
    waiting.set(++id, resolve)
    setTimeout(() => reject(new Error(`no answer to ${method}`)), 15_000)
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`)
    child.stdin.flush()
  })
const call = async (name: string, args: object = {}) => {
  const { result, error } = await ask("tools/call", { name, arguments: args })
  return error
    ? `error ${JSON.stringify(error)}`
    : `${result.isError ? "(failed) " : ""}${
      result.content.map((part: any) =>
        part.type === "text" ? part.text : `<${part.type} ${part.mimeType} ${part.data.length}>`
      ).join(" + ")
    }`
}
try {
  const hello = await ask("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "check", version: "1" }
  })
  console.log("server:", JSON.stringify(hello.result?.serverInfo ?? hello.error))
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`)
  child.stdin.flush()
  const { result: { tools } } = await ask("tools/list", {})
  console.log(
    "tools:",
    tools.map((tool: any) => tool.name).join(" "),
    "| read-only:",
    tools.filter((tool: any) => tool.annotations?.readOnlyHint).length
  )
  console.log("goto:", await call("goto", { url: `http://localhost:${site.port}/` }))
  const look = await call("look")
  console.log("look:", look)
  console.log("click:", await call("click", { on: /\[(e\d+) button/.exec(look)![1] }))
  console.log("again:", await call("click", { on: "e99" }))
  console.log("screenshot:", await call("screenshot"))
} catch (error) {
  console.log(String(error))
}
child.kill()
await child.exited
const stderr = await new Response(child.stderr).text()
if (stderr.trim()) console.log("stderr:", stderr.slice(0, 600))
site.stop(true)
