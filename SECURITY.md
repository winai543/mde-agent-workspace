# Security and known limitations

This is a browser workspace for trusted users and trusted content. Review the following before deployment.

- Anyone with access to the page context can inspect browser requests and storage. Use your own restricted credentials. Keep shared provider credentials behind an authenticated backend you control. Never embed keys in Vite build variables.
- Enabled tools can send requests or make changes without a separate confirmation. Disable unneeded servers, including Web Context Fetcher and Workspace Memory, before handling sensitive material. Treat imported MCP configurations, tool output, attachments and model-generated documents as untrusted until reviewed.
- Inspect exported HTML and runnable demos before opening or distributing them. Remote images and fonts may make network requests. A sandboxed preview does not protect a standalone exported file.
- The initial lockfile has outstanding npm advisories through `@winai/mde`, including MJML, HTML minification, selector parsing, Mermaid and KaTeX dependencies. Some concern tooling and others concern rendering. Browser exploitability has not been established. Avoid processing untrusted input on a shared deployment. Run `npm audit` for the current dependency paths and review upstream fixes before upgrading. CI currently blocks critical findings only.

## Reporting a vulnerability

Use GitHub private vulnerability reporting if enabled, or contact the maintainer privately. Include affected versions, a minimal reproduction with synthetic data and the impact. Keep credentials, personal information and sensitive reproduction details out of public issues.
