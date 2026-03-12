import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { LinkedInBrowser } from "./linkedin.js";
import { registerJobTools } from "./tools/jobs.js";
import { registerMessageTools } from "./tools/messages.js";

const server = new McpServer({
  name: "linkedin-mcp",
  version: "1.0.0",
});

const browser = new LinkedInBrowser();

registerJobTools(server, browser);
registerMessageTools(server, browser);

// Graceful shutdown
process.on("SIGINT", async () => {
  await browser.close();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  await browser.close();
  process.exit(0);
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("LinkedIn MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
