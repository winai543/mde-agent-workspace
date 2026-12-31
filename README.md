# MDE Agent

Build and edit dashboards, slides, technical documents, interactive demos and MJML emails alongside a chat timeline. This React and TypeScript app runs in the browser using [@winai/mde](https://github.com/winai543/mde).

**Try it without credentials.** The built-in engine uses templates, keyword matching and local tools. For model-generated responses, connect a provider in Settings. The repository includes a Vite frontend only.

## Run locally

Clone or download this repository, then open the directory containing `package.json`. Use Node.js 22.22.2 (the version in `.nvmrc`) with npm. With nvm, run `nvm install` and `nvm use` first.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite (usually http://localhost:5173). No environment file or database is required.

1. Select **Q4 Sales Analysis & Executive Dashboard**. The workspace opens as the timeline progresses.
2. Edit the Markdown source and check the preview. Export a copy from the workspace.
3. Start a new task with Ctrl+K or ⌘K. Try **Product Release Announcement Email** to inspect MJML and compiled HTML. Ctrl+. or ⌘. toggles the workspace.

คู่มือเริ่มต้นภาษาไทยอยู่ใน [README.th.md](README.th.md)

## Optional integrations

- **OpenAI or Gemini** — Select the provider in Settings, enter a key and a model available to your account, then test the connection. Re-enter the key after reloading, switching providers or editing the custom endpoint.
- **OpenAI-compatible servers** — Choose the custom provider. For example, a local server can expose `http://localhost:11434/v1` with a model such as `llama3.2`. The app appends `/chat/completions`. Start the server and install the model separately.
- **MCP Hub** — Inspect the four built-in servers and ten tools, manage memory or test a tool. External servers must accept Streamable HTTP POST requests and support browser CORS. Enter a URL or import a configuration like the one below. Local stdio commands are unsupported. A server using session IDs must expose the `Mcp-Session-Id` response header and allow the corresponding request header.

```json
{
  "mcpServers": {
    "example": { "url": "http://localhost:3001/mcp" }
  }
}
```

The example assumes you have a server running at that address. If a connection fails, check the URL, model, browser console, allowed origin, request headers and HTTPS settings. Web fetch can read only responses the browser allows.

## Data and trust

The browser saves task history, generated documents, non-key settings, public MCP configuration and memory locally per origin. **Settings → Export Backup** saves sessions, including message content and tool output. Import merges by session ID and keeps existing copies. Memory and settings are separate. Export before clearing site data or changing origins.

Provider keys stay in page memory. MCP entries with custom headers or URLs containing a query, fragment or @ are excluded from saved configuration. Never put secrets in URLs, prompts, system instructions or committed files. Providers may receive recent messages, document excerpts, attached text, recalled memory and tool results. Enabled tools can run automatically. Review [security and dependency limitations](SECURITY.md) before connecting services or sharing a deployment.

## Build and contribute

| Command | Purpose |
| --- | --- |
| `npm test` | Run offline regression tests |
| `npm run typecheck` | Check TypeScript |
| `npm run build` | Check types and build static files in `dist/` |
| `npm run preview` | Serve an existing build locally |
| `npm run check` | Run tests and the production build |

Serve `dist/` at the root of a static HTTPS origin. For a subpath such as a GitHub Pages project, run `npm run typecheck` and `npx vite build --base=/REPOSITORY/` with the actual repository name. Upload only the generated files. Hosting the frontend does not provide authentication, a private API proxy or shared storage.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the source map and testing workflow. Released under the [MIT License](LICENSE).
