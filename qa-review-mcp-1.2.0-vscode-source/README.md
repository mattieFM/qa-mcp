# QA Review MCP for VS Code

This extension bundles the QA Review MCP server and exposes two agent tools:

- `QA_STORE_BASELINE`: store an approved PNG obtained from the separately attached Figma MCP server.
- `QA_REVIEW`: capture a browser route, compare it with that baseline, and return deterministic ranked issue text plus an annotated pixel-diff image.

The extension does not call Figma or store Figma credentials.

## Install

Install the packaged VSIX from a terminal:

```bash
code --install-extension qa-review-mcp-1.2.0.vsix
```

Then reload VS Code and open a trusted filesystem-backed workspace. The extension bundles the MCP server and its production dependencies; only a Chromium-compatible browser is required for `QA_REVIEW`.

## GitHub Copilot

1. Install the VSIX and open a trusted workspace folder.
2. Run **MCP: List Servers** and confirm **QA Review** is listed.
3. Use Copilot Chat in Agent mode with the QA tools enabled.

The extension registers its bundled stdio server through VS Code's MCP provider API. No `.vscode/mcp.json` file is required.

## Codex IDE extension and CLI

1. Run **QA Review: Configure Codex for This Workspace**.
2. The command verifies Node.js 20+, starts the bundled server, confirms both tools are advertised, and writes a marked block to `.codex/config.toml` without replacing unrelated settings.
3. Restart the Codex IDE extension. The same project configuration is also available to Codex CLI; run `codex mcp list` to inspect it.

The generated Codex policy uses `default_tools_approval_mode = "writes"`, so the read-only review tool can run without a write prompt while baseline storage remains a write operation.

## Figma-first agent workflow

Ask the agent to follow this sequence:

1. Use the attached Figma MCP server's `get_screenshot` for the approved selection, preferably with inline base64 enabled. A temporary PNG URL from `get_screenshot` or `download_assets` is also supported.
2. Pass that exact PNG result and the copied Figma selection link to `QA_STORE_BASELINE`.
3. Call `QA_REVIEW` for the browser route.
4. Fix the highest-ranked region and rerun until `PASS`.


A typical storage handoff is:

```json
{
  "url": "/ui",
  "figmaUrl": "https://www.figma.com/design/AbCdEf1234/App?node-id=12-34",
  "pngBase64": "<exact PNG base64 returned by the Figma MCP server>",
  "overwrite": false
}
```

Use `pngUrl` instead of `pngBase64` when the Figma MCP result is a temporary HTTPS asset URL. Exactly one PNG handoff must be supplied.

`QA_STORE_BASELINE` cannot cryptographically attest which external MCP call produced arbitrary bytes. It requires Figma selection provenance, validates only PNG handoffs, records a SHA-256 checksum, writes content-addressed files, and the server instructions explicitly forbid browser screenshots as baselines.

## Commands

- **QA Review: Configure Codex for This Workspace**
- **QA Review: Verify MCP Setup**
- **QA Review: Open Baseline Manifest**
- **QA Review: Install Playwright Chromium**

The verification command performs a real MCP initialize and `tools/list` exchange against the bundled runtime. It also reports the manifest and browser executable status.

## Settings

- `qaReview.baseUrl`: base for route inputs such as `/ui`.
- `qaReview.allowedHosts`: browser target/navigation allowlist.
- `qaReview.manifestPath`: workspace-relative manifest path; workspace escapes are rejected.
- `qaReview.baselinesDirectory`: workspace-relative content-addressed PNG directory; workspace escapes are rejected.
- `qaReview.browserExecutable`: optional Chromium/Chrome path.
- `qaReview.requireFigmaBaselines`: reject review routes without provenance; enabled by default.
- `qaReview.allowPrivateBaselineUrls`: permit trusted private temporary asset URLs; disabled by default.
- `qaReview.codexNodePath`: Node.js 20+ command used by Codex; defaults to `node`.

Settings are resource-scoped where appropriate, so each folder in a multi-root workspace receives its own QA server definition and manifest. The extension also sets a server-side workspace boundary, preventing a manifest entry from redirecting reads or writes outside that folder.

## Baseline files

**QA Review: Open Baseline Manifest** creates these files when absent:

```text
qa-baselines.json
qa-baselines.schema.json
baselines/
```

`QA_STORE_BASELINE` creates the baseline directory on first use and preserves route-level readiness, mask, viewport, threshold, and color-policy settings when refreshing an intentional Figma design change.
