# MDE Agent Workspace

Build dashboards, slides, technical documents, interactive demos, and MJML emails in a browser workspace with chat, editable Markdown, and live previews. Start with a built-in template or connect a model to work from your own brief. The React and TypeScript app uses [@winai/mde](https://github.com/winai543/mde) to render documents.

[Quick start](#quick-start) · [Workspace](#work-in-the-workspace) · [Model setup](#connect-a-model) · [Usage & Logs](#usage--logs) · [MCP Hub](#mcp-hub) · [Deployment](#build-and-deploy)

![MDE Agent Workspace showing a completed sales task and an interactive dashboard with KPI sparklines and a revenue chart](docs/screenshots/dashboard-workspace.webp)

*The built-in sales template shows the agent’s steps beside an editable dashboard. The examples below use sample data.*

## Quick start

Use Node.js **22.22.2**, the version pinned in [.nvmrc](.nvmrc). If you use nvm, run `nvm install` and `nvm use` from the repository root first.

```sh
npm ci
npm run dev
```

1. Open the URL printed by Vite, usually `http://localhost:5173`.
2. Under **Start with a template**, choose **Q4 Sales Analysis & Executive Dashboard**.
3. Open **Source**, change a headline, then switch to **Preview** to see your edit. Use **Files** to download the document or the print button to save a PDF.

The built-in engine runs templates, keyword matching, and local tools in the browser. It works without an API key, environment file, or database. To generate responses from your own brief with an LLM, configure a model in [Settings](#connect-a-model).

## Work in the Workspace

Pick a mode in the composer or leave it on **Auto**. Attach CSV, Markdown, text, code, or supported images when the task needs source material. Each message accepts up to four attachments of 2 MB each.

In Built-in mode, each text attachment gets its own file in **Files**. CSV reports calculate numeric summaries across all rows, preview up to 25 rows, and plot up to 12 numeric values. Blank cells stay separate from zeroes. Text and code previews show up to 8,000 characters. Markdown imports keep the full source.

For a specific CSV calculation, attach the source file and send `Sum "Revenue" by "Region"` or `ค่าเฉลี่ย "ยอดขาย" แยกตาม "ภูมิภาค"`. Use the column names from the header. Built-in supports sum, average, min, max, and nonblank count. Use `ค้นหา "ข้อความ"` to locate exact text anywhere in the active document. With model tools enabled, the model can also search or read past the preview of a text attachment or the active document.

**Regenerate** can reuse the last request’s text attachments while the tab stays open. After a reload, reattach missing files before sending again. The original text uploads are kept in memory for retries. Generated documents and their snapshots can still contain uploaded content.

For a precise Built-in edit, try `Replace "Draft" with "Final"` or `เปลี่ยน "ฉบับร่าง" เป็น "ฉบับจริง"`. The text must occur exactly once. To append a chart, try `เพิ่มกราฟ: ม.ค.=20, ก.พ.=35`.

| Mode | What you can make |
| --- | --- |
| **Dashboard** | Reports with KPI cards, sparklines, comparison charts, sortable tables, and checklists |
| **Slides** | Slide decks with navigation, speaker notes, and presenter view |
| **Architecture & Docs** | Technical specs, Mermaid diagrams, flow diagrams, and code examples |
| **Interactive Demo** | Runnable HTML and JavaScript examples in an isolated preview |
| **Email (MJML)** | Responsive email templates with desktop and mobile previews, MJML source, and compiled HTML |
| **Create Image** | Image generation and reference-based edits with a configured image model |

The chat records the plan, tool steps, and output. In the Workspace, **Preview** shows the result, **Source** edits Markdown, **Log** shows execution details, and **Files** switches between deliverables or imports another document. The replay bar opens saved document snapshots when a step has one.

<details>
<summary>See the slide and email previews</summary>

### Slides

![The closing slide of the launch deck, with speaker notes, slide navigation, and presenter controls visible](docs/screenshots/presentation-preview.webp)

### Email

![A compiled product release email open beside the chat, with Desktop, Mobile, MJML, and HTML controls](docs/screenshots/email-preview.webp)

</details>

### Export and print

| Output | Where to get it |
| --- | --- |
| Markdown `.md` | **Files** |
| Interactive standalone `.html` | **Files → Standalone .html**. The file embeds the renderer, math fonts, and styles. Demos still use sandbox controls and run when started. External media still needs network access. |
| MJML or compiled email `.html` | **Email** or **Files** |
| PDF or paper | **Print or Save as PDF** in the Workspace toolbar. The selected artifact flows across pages, and long tables repeat their headings. Email prints from its compiled HTML. |
| PNG, JPEG, or WebP | **Download image** in the image preview or **Files** |

**Keyboard shortcuts** – `Ctrl+K` / `⌘K` starts a task, `Ctrl+.` / `⌘.` toggles the Workspace, `Enter` sends a message, and `Shift+Enter` adds a line.

## Connect a model

1. Open **Settings** and choose **OpenAI**, **Gemini**, or **Custom OpenAI-Compatible**. Enter an API key if the provider requires one.
2. Open the **Model ID** menu to browse suggestions, click **Load Models** to see what the provider advertises, or type a model ID directly.
3. Click **Test Model** to verify text generation on the selected API, then **Save & Close**. The test sends a short prompt and can count toward provider usage.

![Model Settings with OpenAI selected and the editable Model ID menu open](docs/screenshots/model-settings.webp)

| Provider | Configuration |
| --- | --- |
| **Built-in** | Local templates and tools. Start here to explore the Workspace without credentials. |
| **OpenAI** | Choose **Chat Completions** or **Responses** according to the selected model. The model catalog can contain IDs for other APIs, so verify your choice with **Test Model**. [OpenAI API guide](https://developers.openai.com/api/docs/guides/migrate-to-responses) |
| **Gemini** | Choose `v1` (stable) or `v1beta` (default). Discovery uses the selected API version and checks for `generateContent` support. [Gemini API versions](https://ai.google.dev/gemini-api/docs/api-versions) |
| **OpenAI-compatible** | Use an Ollama, LM Studio, or OpenRouter preset, or enter a custom base URL. Start local servers and load a model first. The app uses `/models` and `/chat/completions`. Allow the Workspace origin in the server’s CORS settings. [Ollama origin settings](https://docs.ollama.com/faq#how-can-i-allow-additional-web-origins-to-access-ollama) |

**Compatibility options** lets you disable streaming or MCP tool calls. The agent can retry the same model with streaming off when the provider explicitly rejects it. If the first tool request is unsupported, the agent can continue with text generation. Access, rate limits, and model availability depend on the provider and account.

The app remembers the selected model for each provider. Re-enter the API key after reloading the page, switching providers, or editing a custom endpoint.

### Use different models for planning and suggestions

Under **Settings → Workflow models**, enable LLM planning to let a model produce a short plan and recommend tools relevant to the task. The main model receives the plan and the tools available for the task. You can assign a separate model to planning or follow-up suggestions. Leave a role's model ID empty to use the main model. All roles use the selected provider and credentials.

Start with a fast text model for planning and suggestions, then choose the main model for the complexity of the output and any required vision or tool calling. Planning adds one request, and optional follow-up suggestions add another after the result is ready. Click a generated suggestion to put it in the composer for review. If planning fails, the main model continues with the tools available for the task. The MCP toggle applies to both planning and execution.

### Prompt caching

The app puts reusable instructions first, sends tool definitions in a stable order, and places fresh request details after the reusable context. Supported OpenAI and Gemini models can apply their native prefix caches. **Log** shows cached input token counts when the provider reports them. Cache hits depend on matching prefixes, model thresholds, and provider settings. Changing models or tool sets can reduce reuse. The app sends a new generation request each time and leaves cache retention at the provider default.

[OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) · [Gemini context caching](https://ai.google.dev/gemini-api/docs/caching)

### Analyze, create, and edit images

- **Analyze an image.** Choose a vision-capable chat model, attach a PNG, JPEG, or WebP, and ask a question or request a document. Follow-ups can include images from the recent conversation, up to four images per request. [OpenAI vision](https://developers.openai.com/api/docs/guides/images-vision) · [Gemini image understanding](https://ai.google.dev/gemini-api/docs/image-understanding)
- **Create or edit an image.** Choose an image model under **Settings → Image generation**, then select **Create Image** in the composer. Add a reference image if your model supports editing. OpenAI uses the Images API and Gemini uses image output from `generateContent`. Compatible endpoints must return supported raster image data as base64. [OpenAI Images API](https://developers.openai.com/api/reference/resources/images/methods/generate) · [Gemini image generation](https://ai.google.dev/gemini-api/docs/image-generation) · [OpenRouter Images API](https://openrouter.ai/docs/guides/overview/multimodal/image-generation)
- **Reuse an image.** In the Workspace preview, choose **Attach to chat** to send a generated image in another request within the attachment size limit.

## Usage & Logs

Open **Usage & Logs** in the sidebar. Filter by time, provider, model, role, status, or current task. The page shows one row per model request, including planning, the main model's tool rounds, follow-up suggestions, image calls, connection tests, and retries. Built-in tasks and model list requests do not generate model usage rows.

- **Read the totals.** Token counts come from API responses. A dash means the provider did not report that field. A reported zero remains zero. The cards show how many matching requests reported each count. Failed, cancelled, and unconfirmed requests can lack usage data, so the sums cover reported usage only.
- **Understand the breakdown.** Cached input can be part of input. Some APIs include reasoning in output, while Gemini reports candidate output and reasoning separately. Use the provider's reported total to avoid double-counting. The page does not estimate charges or reconcile requests from other browsers or applications. [OpenAI token counting](https://developers.openai.com/api/docs/guides/token-counting) · [Gemini GenerateContent usage](https://ai.google.dev/api/generate-content)
- **Export or clear.** Export the filtered rows to CSV, including timestamps, status, token fields, and provider request and response IDs when available. The logs are stored in a separate IndexedDB database for this browser origin. They contain request metadata and token counts. Prompts, responses, API keys, and MCP tool arguments are excluded. Workspace backups do not include usage logs. **Clear logs** deletes the local usage history.

## MCP Hub

Open **MCP** in the header to manage the four built-in servers, including their tools, resources, and prompt templates and any external Streamable HTTP servers. You can search across servers and tools, enable or disable individual servers or tools, test tools with a generated form or raw JSON, read MCP resources, render MCP prompts into chat, and review, edit, or clear stored memory.

<details>
<summary>See the MCP Hub</summary>

![MCP Hub listing the built-in servers, their connection states, and tool counts](docs/screenshots/mcp-hub.webp)

</details>

For an external server, choose **Install External MCP**, enter its URL, or import a configuration like this one:

```json
{
  "mcpServers": {
    "example": { "url": "http://localhost:3001/mcp" }
  }
}
```

The server must be running and accept Streamable HTTP POST requests from the browser origin. Local stdio commands are unsupported. If the server uses sessions, allow the `Mcp-Session-Id` request header and expose the corresponding response header through CORS.

### Playwright Browser MCP

Install Chrome or Chromium and run `npm run mcp:browser`. In **MCP Hub**, refresh **Browser Automation** at `http://127.0.0.1:8788/mcp`.

The server uses Playwright with the installed browser and the existing `.browser-mcp-profile` directory. It keeps that profile's cookies and site storage across restarts. Stop the previous server before starting the new one so that only one browser owns the profile. Set `MDE_CHROME_PATH` for a browser in a custom location or `MDE_BROWSER_PROFILE_DIR` for a separate automation profile.

For web reading, the agent prefers Playwright and opens a temporary tab so the active tab stays where it was. If Playwright is unavailable or fails, the enabled Web Context Fetcher can read a text response directly. Browser CORS rules still apply to that fallback. Explicit screenshot requests save a Workspace image. When the user asks for visual analysis, select a vision-capable chat model. The agent sends screenshots up to 2 MB to that model.

Browser MCP accepts browser origins on loopback by default. For a hosted Workspace, add its exact frontend origin to the comma-separated `MDE_BROWSER_MCP_ORIGINS` on the MCP server. Keep MCP on loopback for local installations. Use an authenticated HTTPS gateway if publishing it remotely. See the [MCP transport specification](https://modelcontextprotocol.io/specification/2025-03-26/basic/transports).

Run `npm run test:browser-mcp` to check the server with a real browser and a local test page. The test uses a temporary profile.

### Shared Browser MCP and Background Worker

Both services default to localhost for single-user use. Configure `MDE_BROWSER_MCP_TOKENS` and `MDE_WORKER_TOKENS` before sharing the respective service. Each variable takes a JSON object mapping account names to distinct access tokens of at least 32 characters. Use stable account names so users can rotate tokens without losing their jobs or browser profiles. Set `MDE_BROWSER_MCP_ORIGINS` and `MDE_WORKER_ORIGINS` to the exact hosted Workspace origins, and expose the services only through HTTPS.

For Browser MCP, add an `Authorization: Bearer …` header in the external server configuration. For the Worker, enter the URL and access token in **Settings → Remote Background Worker**. After a browser restart, re-enter the worker token and reconnect to continue viewing progress. The app keeps the worker token in memory and leaves it out of backups and job payloads.

A Browser MCP account has its own browser profile. Each Agent run opens a separate MCP session with its own tabs. Browser sessions created by the Agent close when the run ends. Background job reads and cancellations are restricted to the job owner. Run `npm run test:browser-mcp` and `npm run test:worker` to verify both services locally.

## Data and trust

- **Local workspace.** Sessions, documents, and attached or generated images are saved per browser origin, using IndexedDB where available. Non-key settings and memory are stored separately.
- **Backups.** Use **Settings → Export Backup** before clearing site data or moving to a different origin. The backup includes sessions, messages, attached and generated images, and tool results. Import merges by session ID and keeps existing copies.
- **Keys and tools.** Provider keys stay in page memory. External MCP configurations with custom headers or credential-like URLs are excluded from saved configuration. Enabled tools can run automatically. Connected providers may receive recent messages, document excerpts, attachments, memory, and tool results. Review [SECURITY.md](SECURITY.md) before connecting services or sharing a deployment.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The model list is empty or an ID is missing | Enter the exact model ID and use **Test Model**. Check whether your key has access and the selected API supports that model. |
| A request returns `401`, `403`, or `429` | Check the API key, project permissions, quota, or billing in the provider account. |
| A custom endpoint or MCP server works from a terminal but fails in the app | Check the browser’s network console, server URL, allowed origin and headers, and HTTPS requirements. |
| A model rejects streaming or tool calls | Turn off the corresponding setting under **Compatibility options**, then retry. |
| Local history looks empty after moving hosts | Browser storage belongs to the original origin. Import a backup from that Workspace. |

## Build and deploy

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm test` | Run offline regression tests |
| `npm run typecheck` | Check TypeScript |
| `npm run build` | Check types and build static files in `dist/` |
| `npm run preview` | Serve the built app locally |
| `npm run check` | Run tests and the production build |

Serve `dist/` from a static HTTPS host. For a GitHub Pages subpath, run `npm run typecheck` and `npx vite build --base=/REPOSITORY/`, replacing `REPOSITORY` with the actual path. Deploy the generated files in `dist/`. The static app runs requests from the browser. For a shared deployment that needs sign-in, shared storage, or centrally managed provider keys, supply those services separately.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the source map and testing workflow. Released under the [MIT License](LICENSE).
