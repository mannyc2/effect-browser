import { Chromium } from "@effect-browser/chromium"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Layer } from "effect"
import { BrowserTools } from "effect-browser"
import { McpProtocol, McpServer } from "effect/ai"

const server = McpServer.layerStdio({
  name: "browser",
  version: "1.0.0",
  protocols: [McpProtocol.v2025_11_25],
  registrations: McpServer.toolkit(BrowserTools.toolkit)
})

export const main = server.pipe(
  Layer.provide(BrowserTools.layer),
  Layer.provide(Chromium.layer),
  Layer.provide(NodeServices.layer),
  Layer.launch
)

NodeRuntime.runMain(main)
