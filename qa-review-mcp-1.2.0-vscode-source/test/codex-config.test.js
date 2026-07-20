"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  MANAGED_END,
  MANAGED_START,
  createCodexBlock,
  mergeManagedBlock,
} = require("../lib/codex-config.js");

test("Codex block contains a stdio server and deterministic environment table", () => {
  const block = createCodexBlock({
    nodeCommand: "/usr/bin/node",
    launcherPath: "/home/user/.cache/QA Review/launch.cjs",
    cwd: "/work/app",
    env: {
      QA_REQUIRE_FIGMA_BASELINES: "1",
      QA_BASELINES_FILE: "/work/app/qa-baselines.json",
    },
  });

  assert.match(block, /^# >>> QA Review MCP/m);
  assert.match(block, /\[mcp_servers\.qa_review\]/);
  assert.match(block, /command = "\/usr\/bin\/node"/);
  assert.match(block, /args = \["\/home\/user\/\.cache\/QA Review\/launch\.cjs"\]/);
  assert.ok(
    block.indexOf("QA_BASELINES_FILE") < block.indexOf("QA_REQUIRE_FIGMA_BASELINES"),
  );
  assert.match(block, /default_tools_approval_mode = "writes"/);
});

test("managed block is appended then replaced without touching user configuration", () => {
  const first = createCodexBlock({
    nodeCommand: "node",
    launcherPath: "/old/launch.cjs",
    cwd: "/work",
    env: { QA_BASE_URL: "http://localhost:8080" },
  });
  const inserted = mergeManagedBlock('model = "gpt-5"\n', first);
  assert.match(inserted, /model = "gpt-5"/);
  assert.equal((inserted.match(new RegExp(MANAGED_START, "g")) ?? []).length, 1);

  const second = createCodexBlock({
    nodeCommand: "node",
    launcherPath: "/new/launch.cjs",
    cwd: "/work",
    env: { QA_BASE_URL: "http://localhost:3000" },
  });
  const replaced = mergeManagedBlock(inserted, second);
  assert.match(replaced, /model = "gpt-5"/);
  assert.doesNotMatch(replaced, /\/old\/launch/);
  assert.match(replaced, /\/new\/launch/);
  assert.equal((replaced.match(new RegExp(MANAGED_END, "g")) ?? []).length, 1);
});

test("unmanaged duplicate and damaged markers are rejected", () => {
  assert.throws(
    () => mergeManagedBlock("[mcp_servers.qa_review]\ncommand = \"node\"\n", "block"),
    /unmanaged/,
  );
  assert.throws(() => mergeManagedBlock(`${MANAGED_START}\n`, "block"), /incomplete/);
});
