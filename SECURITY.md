# Security and known limitations

This is a browser workspace for trusted users and trusted content. Review the following before deployment.

- Anyone with access to the page context can inspect browser requests and storage. Use your own restricted credentials. Keep shared provider credentials behind an authenticated backend you control. Never embed keys in Vite build variables.
- Enabled tools can send requests or make changes without a separate confirmation. Disable unneeded servers, including Web Context Fetcher and Workspace Memory, before handling sensitive material. Treat imported MCP configurations, tool output, attachments and model-generated documents as untrusted until reviewed.
- Inspect exported HTML and runnable demos before opening or distributing them. Remote images and fonts may make network requests. Standalone MDE HTML runs demos in a sandboxed iframe when enabled at export. Exported email HTML is a separate format and opens under the browser’s normal HTML rules.
- `npm audit` still flags `html-minifier-terser` through `@winai/mde` and `mjml-browser`. The installed MJML release disables optional HTML minification by default, and MDE leaves it off. The prebuilt browser compiler can contain bundled dependencies that npm overrides cannot update. Continue to use trusted email content and track updates to the compiler. CI blocks critical findings.
- The npm overrides select patched parser and rendering dependencies. The install script restores the `isTag` export required by `cheerio-select` with the patched version of `domutils`. Use `npm ci` with lifecycle scripts enabled, and revisit the overrides and script when updating MDE or MJML.

## Reporting a vulnerability

Use GitHub private vulnerability reporting if enabled, or contact the maintainer privately. Include affected versions, a minimal reproduction with synthetic data and the impact. Keep credentials, personal information and sensitive reproduction details out of public issues.
