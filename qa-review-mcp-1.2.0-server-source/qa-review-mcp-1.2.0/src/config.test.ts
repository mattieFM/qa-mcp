import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PNG } from "pngjs";
import {
  getBaselineManifestPath,
  loadResolvedRouteConfig,
  normalizeTargetUrl,
  routeCandidates,
} from "./config.js";

function writeBlankPng(path: string): void {
  const png = new PNG({ width: 10, height: 10 });
  png.data.fill(255);
  writeFileSync(path, PNG.sync.write(png));
}

test("URL normalization and manifest route association", { concurrency: false }, () => {
  const directory = mkdtempSync(join(tmpdir(), "qa-review-config-"));
  const baselinePath = join(directory, "ui.png");
  const manifestPath = join(directory, "qa-baselines.json");
  writeBlankPng(baselinePath);
  writeFileSync(
    manifestPath,
    JSON.stringify({
      defaults: { viewport: { width: 1280, height: 720 }, maxDiffPercent: 0.25 },
      routes: {
        "/ui?mode=dark": {
          baseline: "ui.png",
          colorScheme: "dark",
          maskSelectors: ["[data-dynamic]"],
        },
      },
    }),
  );

  const previousManifest = process.env.QA_BASELINES_FILE;
  const previousHosts = process.env.QA_ALLOWED_HOSTS;
  process.env.QA_BASELINES_FILE = manifestPath;
  process.env.QA_ALLOWED_HOSTS = "localhost";

  try {
    const url = normalizeTargetUrl("localhost:8080/ui?mode=dark");
    const config = loadResolvedRouteConfig(url);
    assert.equal(url.toString(), "http://localhost:8080/ui?mode=dark");
    assert.equal(config.baselineKey, "/ui?mode=dark");
    assert.equal(config.baseline, baselinePath);
    assert.deepEqual(config.viewport, { width: 1280, height: 720 });
    assert.equal(config.colorScheme, "dark");
    assert.equal(config.maxDiffPercent, 0.25);
    assert.deepEqual(config.maskSelectors, ["[data-dynamic]"]);
    assert.ok(routeCandidates(url).includes("/ui?mode=dark"));
  } finally {
    if (previousManifest === undefined) delete process.env.QA_BASELINES_FILE;
    else process.env.QA_BASELINES_FILE = previousManifest;
    if (previousHosts === undefined) delete process.env.QA_ALLOWED_HOSTS;
    else process.env.QA_ALLOWED_HOSTS = previousHosts;
    rmSync(directory, { recursive: true, force: true });
  }
});

test("non-allowlisted hosts are rejected", { concurrency: false }, () => {
  const previousHosts = process.env.QA_ALLOWED_HOSTS;
  process.env.QA_ALLOWED_HOSTS = "localhost";
  try {
    assert.throws(() => normalizeTargetUrl("https://example.com/ui"), /not allowed/);
  } finally {
    if (previousHosts === undefined) delete process.env.QA_ALLOWED_HOSTS;
    else process.env.QA_ALLOWED_HOSTS = previousHosts;
  }
});


test("extension workspace boundary rejects manifest and baseline escapes", { concurrency: false }, () => {
  const workspace = mkdtempSync(join(tmpdir(), "qa-review-workspace-"));
  const outside = mkdtempSync(join(tmpdir(), "qa-review-outside-"));
  const previousRoot = process.env.QA_WORKSPACE_ROOT;
  const previousFolder = process.env.QA_WORKSPACE_FOLDER;
  const previousManifest = process.env.QA_BASELINES_FILE;
  const previousHosts = process.env.QA_ALLOWED_HOSTS;

  try {
    process.env.QA_WORKSPACE_ROOT = workspace;
    delete process.env.QA_WORKSPACE_FOLDER;
    process.env.QA_ALLOWED_HOSTS = "localhost";
    process.env.QA_BASELINES_FILE = join(outside, "qa-baselines.json");
    assert.throws(() => getBaselineManifestPath(), /must stay inside the active QA workspace/);

    const baselinePath = join(outside, "outside.png");
    writeBlankPng(baselinePath);
    const manifestPath = join(workspace, "qa-baselines.json");
    writeFileSync(
      manifestPath,
      JSON.stringify({ routes: { "/ui": { baseline: baselinePath } } }),
    );
    process.env.QA_BASELINES_FILE = manifestPath;
    assert.throws(
      () => loadResolvedRouteConfig(normalizeTargetUrl("localhost:8080/ui")),
      /Baseline for .* must stay inside the active QA workspace/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.QA_WORKSPACE_ROOT;
    else process.env.QA_WORKSPACE_ROOT = previousRoot;
    if (previousFolder === undefined) delete process.env.QA_WORKSPACE_FOLDER;
    else process.env.QA_WORKSPACE_FOLDER = previousFolder;
    if (previousManifest === undefined) delete process.env.QA_BASELINES_FILE;
    else process.env.QA_BASELINES_FILE = previousManifest;
    if (previousHosts === undefined) delete process.env.QA_ALLOWED_HOSTS;
    else process.env.QA_ALLOWED_HOSTS = previousHosts;
    rmSync(workspace, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});
