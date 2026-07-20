# QA Review MCP

A small TypeScript stdio MCP server for Figma-first, deterministic browser visual QA.

It exposes two tools:

- `QA_STORE_BASELINE` stores an approved PNG returned by a separately attached Figma MCP server and associates it with a browser route.
- `QA_REVIEW` captures the route with Playwright, compares it with the associated PNG, and returns deterministic issue text, structured measurements, and an annotated pixel-diff PNG.

The server does **not** contain a Figma client, token, or Figma API tool. The agent uses its existing Figma MCP connection first and hands that result to `QA_STORE_BASELINE`.

## Agent workflow

1. Use the attached Figma MCP server on the approved frame or component.
   - Prefer `get_screenshot` with inline base64 output for a single PNG.
   - A temporary PNG URL from `get_screenshot` or `download_assets` is also accepted.
2. Call `QA_STORE_BASELINE` with the browser route, copied Figma selection link, and exactly one of `pngBase64` or `pngUrl`.
3. Implement or update the UI.
4. Call `QA_REVIEW` with the route and any required session state.
5. Fix Region 1 first, continue in rank order, and rerun with the same inputs until the status is `PASS`.

Do not refresh a baseline merely to hide a review failure. Set `overwrite: true` only after confirming an intentional design change in Figma.

## Install the standalone server

```bash
npm install
npm run build
npx playwright install chromium
```

The server also detects common system Chromium and Chrome paths. Set `QA_BROWSER_EXECUTABLE` when needed.

## Connect an MCP host

```json
{
  "mcpServers": {
    "qa-review": {
      "command": "node",
      "args": ["/absolute/path/to/qa-review-mcp/dist/index.js"],
      "env": {
        "QA_BASELINES_FILE": "/absolute/path/to/project/qa-baselines.json",
        "QA_ALLOWED_HOSTS": "localhost,127.0.0.1",
        "QA_REQUIRE_FIGMA_BASELINES": "1"
      }
    }
  }
}
```

Examples for generic MCP hosts, VS Code, and Codex are in `mcp-config.example.json` and `examples/`.

## Store a baseline

Inline PNG returned by Figma MCP:

```json
{
  "url": "/ui",
  "figmaUrl": "https://www.figma.com/design/AbCdEf1234/App?node-id=12-34",
  "pngBase64": "<exact PNG base64 returned by Figma MCP get_screenshot>",
  "overwrite": false
}
```

Temporary URL returned by Figma MCP:

```json
{
  "url": "/ui",
  "figmaUrl": "https://www.figma.com/design/AbCdEf1234/App?node-id=12-34",
  "pngUrl": "https://<temporary-url-returned-by-figma-mcp>",
  "overwrite": false
}
```

`QA_STORE_BASELINE` validates the complete PNG, dimensions, byte and pixel limits, and Figma selection URL. It writes a content-addressed file, records SHA-256 and Figma MCP provenance, and atomically updates `qa-baselines.json`. A temporary URL is restricted to HTTPS and protected against private-address SSRF by default.

There is no cryptographic cross-MCP attestation proving which upstream tool produced arbitrary caller-supplied bytes. The server enforces the Figma selection provenance contract, accepts only Figma MCP-compatible PNG handoffs, embeds the required workflow in MCP server instructions, and checksum-locks what was stored.

## Review a route

Minimal call:

```json
{
  "url": "localhost:8080/ui"
}
```

Authenticated state is optional:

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

Supplied headers are scoped to the target origin. Local and session storage are installed before application scripts run. Cookies and HTTP Basic credentials are also supported.

A failing result includes:

- deterministic ranked regions with CSS-pixel coordinates, changed-pixel counts, density, severity, location, and geometric pattern hints;
- structured JSON containing the same measurements;
- an annotated PNG where magenta/blue marks changed pixels, orange marks dimension-only areas, and numbered boxes map to the ranked text.

A width or height mismatch always fails. The stored baseline SHA-256 is verified before every comparison.

## Baseline manifest

`QA_STORE_BASELINE` can create the manifest. To establish shared defaults first, copy `qa-baselines.example.json`:

```json
{
  "$schema": "./qa-baselines.schema.json",
  "defaults": {
    "viewport": { "width": 1440, "height": 900 },
    "pixelThreshold": 0.1,
    "maxDiffPercent": 0.1,
    "settleMs": 250,
    "timezoneId": "UTC",
    "locale": "en-US"
  },
  "routes": {}
}
```

When a route is first stored, its viewport defaults to the Figma PNG dimensions. Existing route policy such as `waitForSelector`, masks, color scheme, and thresholds is preserved when the baseline is refreshed.

Route matching checks the exact URL, origin plus path/query/hash, path/query/hash, and finally path. A key such as `/ui` therefore works across local ports.

`pixelThreshold` is the per-pixel perceptual sensitivity from `0` to `1`; smaller is stricter. `maxDiffPercent` is the percentage of the compared canvas allowed before failure. `maskSelectors` neutralizes only genuinely nondeterministic rectangles in both images.

## Environment variables

| Variable | Default | Purpose |
|---|---:|---|
| `QA_WORKSPACE_ROOT` | unset | When set by the VS Code extension, restricts the manifest and all baseline PNGs to this workspace |
| `QA_BASELINES_FILE` | `./qa-baselines.json` | Baseline manifest path |
| `QA_BASELINES_DIR` | `<manifest-dir>/baselines` | Content-addressed baseline directory |
| `QA_BASE_URL` | `http://localhost:8080` | Base for an input such as `/ui` |
| `QA_ALLOWED_HOSTS` | local loopback hosts | Comma-separated browser target/navigation allowlist |
| `QA_REQUIRE_FIGMA_BASELINES` | unset | Set to `1` to reject routes without recorded Figma provenance |
| `QA_BROWSER_EXECUTABLE` | auto-detect | Chromium or Chrome executable |
| `QA_CHROMIUM_NO_SANDBOX` | unset | Set to `1` only in a trusted container that requires it |
| `QA_MAX_PIXELS` | `25000000` | Maximum screenshot/diff canvas pixels |
| `QA_MAX_BASELINE_BYTES` | `104857600` | Maximum baseline PNG bytes |
| `QA_BASELINE_DOWNLOAD_TIMEOUT_MS` | `30000` | Temporary Figma MCP URL timeout |
| `QA_ALLOW_PRIVATE_BASELINE_URLS` | unset | Set to `1` only to allow trusted private temporary URLs |

When `QA_WORKSPACE_ROOT` (or the compatibility alias `QA_WORKSPACE_FOLDER`) is set, manifest, baseline-directory, and manifest-referenced PNG paths are rejected if they escape that workspace.

Use `QA_ALLOWED_HOSTS=*` only deliberately. Temporary baseline URLs are not logged or persisted; only the final asset hostname is recorded.

## VS Code extension

The companion `QA Review MCP` VS Code extension bundles this server. It registers the server through VS Code's MCP provider API for GitHub Copilot and includes a command that writes a managed project `.codex/config.toml` entry for the Codex IDE extension and CLI.

## Development

```bash
npm run check
npm test
npm run dev
```

Every review uses a fresh isolated browser context. The Chromium process is reused for repeated calls. Protocol messages are written only through MCP stdio; diagnostic errors go to stderr.
