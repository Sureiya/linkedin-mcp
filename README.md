# linkedin-mcp

MCP server for LinkedIn via Playwright. Exposes tools for job search and messaging history retrieval.

## Setup

```bash
npm install
npx playwright install chromium
npm run build
```

## Usage

Add to your Claude Code MCP config:

```json
{
  "mcpServers": {
    "linkedin": {
      "command": "node",
      "args": ["/path/to/linkedin-mcp/build/index.js"]
    }
  }
}
```

On first use, a browser window opens for LinkedIn login. After logging in, auth is saved to `~/.linkedin-mcp/auth.json` and subsequent runs are headless.

## Tools

| Tool | Description |
|------|-------------|
| `search_jobs` | Search LinkedIn jobs by keywords and optional location |
| `get_job` | Get full details for a specific job posting |
| `get_conversations` | List recent messaging conversations |
| `get_messages` | Get messages from a specific conversation |
