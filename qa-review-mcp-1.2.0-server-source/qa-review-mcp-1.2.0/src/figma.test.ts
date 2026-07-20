import assert from "node:assert/strict";
import test from "node:test";
import { PNG } from "pngjs";
import {
  consumeFigmaMcpPng,
  parseFigmaNodeReference,
  type FetchLike,
} from "./figma.js";

function makePng(width: number, height: number, value = 255): Buffer {
  const png = new PNG({ width, height });
  png.data.fill(value);
  return PNG.sync.write(png);
}

test("Figma selection URLs are normalized and node IDs must agree", () => {
  const parsed = parseFigmaNodeReference(
    "https://www.figma.com/design/AbCdEf1234/App?node-id=12-34&t=example",
  );
  assert.equal(parsed.fileKey, "AbCdEf1234");
  assert.equal(parsed.nodeId, "12:34");
  assert.equal(
    parsed.figmaUrl,
    "https://www.figma.com/design/AbCdEf1234?node-id=12%3A34",
  );

  assert.throws(
    () =>
      parseFigmaNodeReference(
        "https://www.figma.com/design/AbCdEf1234/App?node-id=12-34",
        "12:35",
      ),
    /does not match/,
  );
  assert.throws(
    () => parseFigmaNodeReference("https://example.com/design/AbCdEf1234/App?node-id=12-34"),
    /hosted by figma/,
  );
});

test("inline PNG output from Figma MCP is validated without any Figma API call", async () => {
  const png = makePng(80, 60);
  let fetchCalls = 0;
  const fetchImpl = (async () => {
    fetchCalls += 1;
    throw new Error("fetch must not be called for inline output");
  }) as FetchLike;

  const result = await consumeFigmaMcpPng(
    {
      url: "localhost:8080/ui",
      figmaUrl: "https://www.figma.com/design/AbCdEf1234/App?node-id=12-34",
      pngBase64: `data:image/png;base64,${png.toString("base64")}`,
      overwrite: false,
    },
    { fetchImpl, now: () => new Date("2026-07-20T12:00:00.000Z") },
  );

  assert.equal(fetchCalls, 0);
  assert.equal(result.png.equals(png), true);
  assert.equal(result.source.provider, "figma-mcp");
  assert.equal(result.source.delivery, "inline-base64");
  assert.equal(result.source.width, 80);
  assert.equal(result.source.height, 60);
  assert.equal(result.source.storedAt, "2026-07-20T12:00:00.000Z");
  assert.equal(result.source.fileKey, "AbCdEf1234");
  assert.equal(result.source.nodeId, "12:34");
});

test("temporary PNG URL from Figma MCP is downloaded directly and records only its host", async () => {
  const png = makePng(96, 64);
  const calls: Array<{ url: string; method: string | undefined; authorization: string | null }> = [];
  const checked: string[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(input),
      method: init?.method,
      authorization: headers.get("authorization"),
    });
    return new Response(new Uint8Array(png), {
      status: 200,
      headers: { "content-type": "image/png" },
    });
  }) as FetchLike;

  const result = await consumeFigmaMcpPng(
    {
      url: "/ui",
      figmaUrl: "https://www.figma.com/design/AbCdEf1234/App?node-id=12-34",
      pngUrl: "https://figma-assets.example/temporary/render.png?signature=secret",
      overwrite: false,
    },
    {
      fetchImpl,
      assertRemoteUrl: async (url) => {
        checked.push(url.toString());
      },
      now: () => new Date("2026-07-20T12:30:00.000Z"),
    },
  );

  assert.deepEqual(checked, [
    "https://figma-assets.example/temporary/render.png?signature=secret",
  ]);
  assert.deepEqual(calls, [
    {
      url: "https://figma-assets.example/temporary/render.png?signature=secret",
      method: "GET",
      authorization: null,
    },
  ]);
  assert.equal(result.png.equals(png), true);
  assert.equal(result.source.delivery, "temporary-url");
  assert.equal(result.source.assetHost, "figma-assets.example");
  assert.equal(result.source.width, 96);
  assert.equal(result.source.height, 64);
});

test("non-PNG handoffs are rejected", async () => {
  await assert.rejects(
    consumeFigmaMcpPng({
      url: "/ui",
      figmaUrl: "https://www.figma.com/design/AbCdEf1234/App?node-id=12-34",
      pngBase64: Buffer.from("not a png").toString("base64"),
      overwrite: false,
    }),
    /not a PNG/,
  );
});
