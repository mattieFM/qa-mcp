import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { PNG } from "pngjs";
import type { FetchLike } from "./figma.js";
import { assertBaselineIntegrity } from "./review.js";
import { QaStoreBaselineInputSchema } from "./schemas.js";
import { runQaStoreBaseline } from "./store-baseline.js";

function makePng(width: number, height: number, value = 255): Buffer {
  const png = new PNG({ width, height });
  png.data.fill(value);
  return PNG.sync.write(png);
}

test("QA_STORE_BASELINE requires exactly one Figma MCP PNG handoff", () => {
  const base = {
    url: "/ui",
    figmaUrl: "https://www.figma.com/design/AbCdEf1234/App?node-id=1-2",
  };

  assert.equal(QaStoreBaselineInputSchema.safeParse(base).success, false);
  assert.equal(
    QaStoreBaselineInputSchema.safeParse({
      ...base,
      pngBase64: "abc=",
      pngUrl: "https://assets.example/image.png",
    }).success,
    false,
  );
  assert.equal(
    QaStoreBaselineInputSchema.safeParse({
      ...base,
      imagePath: "/tmp/browser.png",
      pngBase64: "abc=",
    }).success,
    false,
  );
});

test("a Figma MCP PNG is stored content-addressed with provenance and route policy preserved", { concurrency: false }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "qa-figma-baseline-"));
  const manifestPath = join(directory, "qa-baselines.json");
  const baselineRoot = join(directory, "approved-baselines");
  const legacyPng = makePng(100, 80, 220);
  writeFileSync(join(directory, "legacy.png"), legacyPng);
  writeFileSync(
    manifestPath,
    JSON.stringify({
      defaults: { viewport: { width: 100, height: 80 } },
      routes: {
        "/ui": {
          baseline: "legacy.png",
          waitForSelector: "[data-ready]",
        },
      },
    }),
  );

  const previous = captureEnv();
  process.env.QA_BASELINES_FILE = manifestPath;
  process.env.QA_BASELINES_DIR = baselineRoot;
  process.env.QA_ALLOWED_HOSTS = "localhost";
  delete process.env.FIGMA_ACCESS_TOKEN;

  const png = makePng(100, 80);
  try {
    const result = await runQaStoreBaseline(
      {
        url: "localhost:8080/ui",
        figmaUrl: "https://www.figma.com/design/AbCdEf1234/App?node-id=1-2",
        pngBase64: png.toString("base64"),
        overwrite: true,
      },
      { now: () => new Date("2026-07-20T13:00:00.000Z") },
    );

    assert.equal(result.structured.status, "stored");
    assert.equal(result.structured.routeKey, "/ui");
    assert.equal(result.structured.routeCreated, false);
    assert.equal(result.structured.baselineChanged, true);
    assert.equal(result.structured.source.provider, "figma-mcp");
    assert.equal(result.structured.source.delivery, "inline-base64");

    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      routes: Record<string, {
        baseline: string;
        waitForSelector?: string;
        baselineSource?: {
          sha256: string;
          provider: string;
          nodeId: string;
          storedAt: string;
        };
      }>;
    };
    const route = manifest.routes["/ui"];
    assert.ok(route);
    assert.equal(route.waitForSelector, "[data-ready]");
    assert.equal(route.baselineSource?.provider, "figma-mcp");
    assert.equal(route.baselineSource?.nodeId, "1:2");
    assert.equal(route.baselineSource?.storedAt, "2026-07-20T13:00:00.000Z");
    assert.match(route.baseline, /^approved-baselines\/ui--[a-f0-9]{16}\.png$/);

    const storedPath = resolve(dirname(manifestPath), route.baseline);
    assert.equal(existsSync(storedPath), true);
    const stored = readFileSync(storedPath);
    assert.equal(stored.equals(png), true);
    const sha256 = createHash("sha256").update(stored).digest("hex");
    assert.equal(route.baselineSource?.sha256, sha256);
    assert.doesNotThrow(() => assertBaselineIntegrity(stored, result.structured.source));
    assert.throws(
      () => assertBaselineIntegrity(makePng(100, 80, 0), result.structured.source),
      /integrity check failed/,
    );
  } finally {
    restoreEnv(previous);
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a different existing baseline requires an explicit overwrite", { concurrency: false }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "qa-figma-overwrite-"));
  const manifestPath = join(directory, "qa-baselines.json");
  const oldPng = makePng(20, 20, 200);
  writeFileSync(join(directory, "old.png"), oldPng);
  writeFileSync(
    manifestPath,
    JSON.stringify({ routes: { "/ui": { baseline: "old.png" } } }),
  );

  const previous = captureEnv();
  process.env.QA_BASELINES_FILE = manifestPath;
  process.env.QA_BASELINES_DIR = join(directory, "baselines");
  process.env.QA_ALLOWED_HOSTS = "localhost";

  try {
    await assert.rejects(
      runQaStoreBaseline({
        url: "/ui",
        figmaUrl: "https://www.figma.com/design/AbCdEf1234/App?node-id=1-2",
        pngBase64: makePng(20, 20).toString("base64"),
        overwrite: false,
      }),
      /overwrite=true/,
    );
  } finally {
    restoreEnv(previous);
    rmSync(directory, { recursive: true, force: true });
  }
});

test("no baseline or manifest is written when a temporary Figma MCP URL fails", { concurrency: false }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "qa-figma-failure-"));
  const manifestPath = join(directory, "qa-baselines.json");
  const baselineRoot = join(directory, "baselines");
  const previous = captureEnv();
  process.env.QA_BASELINES_FILE = manifestPath;
  process.env.QA_BASELINES_DIR = baselineRoot;
  process.env.QA_ALLOWED_HOSTS = "localhost";

  const fetchImpl = (async () => new Response("download failed", { status: 502 })) as FetchLike;

  try {
    await assert.rejects(
      runQaStoreBaseline(
        {
          url: "/ui",
          figmaUrl: "https://www.figma.com/design/AbCdEf1234/App?node-id=1-2",
          pngUrl: "https://figma-assets.example/baseline.png",
          overwrite: false,
        },
        { fetchImpl, assertRemoteUrl: async () => undefined },
      ),
      /download failed with HTTP 502/,
    );
    assert.equal(existsSync(manifestPath), false);
    assert.equal(existsSync(baselineRoot), false);
  } finally {
    restoreEnv(previous);
    rmSync(directory, { recursive: true, force: true });
  }
});

function captureEnv(): Record<string, string | undefined> {
  return {
    QA_BASELINES_FILE: process.env.QA_BASELINES_FILE,
    QA_BASELINES_DIR: process.env.QA_BASELINES_DIR,
    QA_ALLOWED_HOSTS: process.env.QA_ALLOWED_HOSTS,
    FIGMA_ACCESS_TOKEN: process.env.FIGMA_ACCESS_TOKEN,
  };
}

function restoreEnv(values: Record<string, string | undefined>): void {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
