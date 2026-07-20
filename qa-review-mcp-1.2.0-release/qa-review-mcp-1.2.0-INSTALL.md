# QA Review MCP 1.2.0

This release contains a VS Code extension and a standalone TypeScript MCP server for deterministic browser visual QA.

## Architecture

The server exposes exactly two tools:

- `QA_STORE_BASELINE` stores an approved PNG handed off by a separately attached Figma MCP server.
- `QA_REVIEW` captures a browser route, compares it with the stored baseline, and returns deterministic ranked issue text, structured measurements, and an annotated PNG diff.

There is no Figma API client, Figma token, or Figma-fetching tool in this package. The agent must call its attached Figma MCP server first, then pass the exact inline PNG base64 or temporary HTTPS PNG URL to `QA_STORE_BASELINE` together with the Figma selection link.

## Install the VS Code extension

```bash
code --install-extension qa-review-mcp-1.2.0.vsix
```

Alternatively, use **Extensions: Install from VSIX...** in VS Code. Reload VS Code and open a trusted filesystem-backed workspace.

### GitHub Copilot

The extension registers the bundled server through VS Code's MCP provider API. Open **MCP: List Servers** and confirm **QA Review** is present, then use Copilot Chat in Agent mode.

### Codex IDE extension and CLI

Run **QA Review: Configure Codex for This Workspace**. The extension verifies Node.js 20+, probes the MCP server, and atomically adds a managed server block to `.codex/config.toml` without replacing unrelated settings. Restart the Codex extension. The same project configuration is visible to Codex CLI through `codex mcp list`.

## Agent workflow

1. Call the separately attached Figma MCP server for the approved selection. Prefer `get_screenshot`; `download_assets` temporary PNG URLs are also accepted.
2. Call `QA_STORE_BASELINE` with the route, Figma selection link, and exactly one of `pngBase64` or `pngUrl`.
3. Call `QA_REVIEW` for the browser route.
4. Fix Region 1 first and rerun until the status is `PASS`.

Example baseline handoff:

```json
{
  "url": "/ui",
  "figmaUrl": "https://www.figma.com/design/AbCdEf1234/App?node-id=12-34",
  "pngBase64": "<exact PNG base64 returned by Figma MCP>",
  "overwrite": false
}
```

Example authenticated review:

```json
{
  "url": "http://localhost:8080/ui",
  "headers": {
    "Authorization": "Bearer <token>"
  },
  "localStorage": {
    "featureFlags": "{\"newNavigation\":true}"
  },
  "sessionStorage": {
    "qaMode": "true"
  },
  "cookies": [
    {
      "name": "session",
      "value": "<session-value>",
      "url": "http://localhost:8080"
    }
  ]
}
```

## Safety and determinism

- Baselines are content-addressed and checksum-locked with SHA-256.
- The manifest records the Figma selection, node, dimensions, delivery method, and storage time.
- Existing baselines require `overwrite: true` before replacement.
- The extension confines manifest and baseline reads/writes to the active workspace.
- Temporary baseline URLs are HTTPS-only, redirect-limited, timeout-protected, and private-address blocked by default.
- Browser targets are host-allowlisted, and supplied headers are scoped to the target origin.
- Cross-MCP byte origin cannot be cryptographically attested; the tool enforces the Figma-first workflow and provenance contract, validates the PNG, and records its digest.

## Verification performed

- 15 MCP server unit tests passed.
- 4 VS Code extension tests passed.
- Final VSIX archive and XML/package structure validated.
- End-to-end test against the final VSIX verified both tools, baseline storage, a zero-pixel `PASS`, a 64,000-pixel `FAIL`, one ranked issue region, and a returned PNG diff.
