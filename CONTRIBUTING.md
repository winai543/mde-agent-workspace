# Contributing

Use the Node version in `.nvmrc`. Run `npm ci` from the repository root and `npm run dev` to start Vite. Keep changes focused and include a regression test for behavioral fixes.

## Source map

| Path | Responsibility |
| --- | --- |
| `src/App.tsx`, `src/types.ts` | Task lifecycle, UI state and shared contracts |
| `src/lib/sessions.ts` | Restore and validate saved sessions and backups |
| `src/lib/scenarios.ts` | Starter prompts and built-in templates |
| `src/lib/agentEngine.ts` | Local execution, model requests and tool loops |
| `src/lib/llmWorkflow.ts`, `src/lib/llmClient.ts` | Role-specific prompts, tool selection, model transport, and streaming |
| `src/lib/llmUsage.ts`, `src/components/UsageModal.tsx` | Provider-reported usage, local request logs, filters, and CSV export |
| `src/lib/mcpRegistry.ts`, `src/lib/documentTools.ts` | Tool schemas, execution, memory and HTTP transport |
| `src/lib/mde.ts`, `src/components/` | Rendering, exports and user interface |
| `tests/` | Node tests with mocked browser storage and HTTP |

## Before opening a pull request

1. Run `npm run check` and `npm audit`. Include changes to `package-lock.json` when updating dependencies. Review new advisories against [SECURITY.md](SECURITY.md).
2. For UI changes, run `npm run preview`. Create a dashboard, edit its source, reload and reopen the task. Confirm the edit survives. Try stopping a task and starting another. Check email preview and export at desktop and mobile widths.
3. Describe the change, how you tested it and any remaining limitations. Use synthetic examples and remove credentials, private conversations and customer data from screenshots and fixtures.

GitHub Actions runs installation, tests, type checking, build and an audit on pushes and pull requests. The audit step fails on critical findings. Review lower severity findings in the job output too.
