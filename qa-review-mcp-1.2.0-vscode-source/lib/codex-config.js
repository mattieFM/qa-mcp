"use strict";

const MANAGED_START = "# >>> QA Review MCP: managed by qa-review-mcp extension";
const MANAGED_END = "# <<< QA Review MCP: managed by qa-review-mcp extension";
const SERVER_NAME = "qa_review";

function tomlString(value) {
  if (typeof value !== "string") throw new TypeError("TOML values must be strings.");
  return JSON.stringify(value);
}

function createCodexBlock({ nodeCommand, launcherPath, cwd, env }) {
  const sortedEnv = Object.entries(env)
    .filter(([, value]) => value !== undefined && value !== "")
    .sort(([left], [right]) => left.localeCompare(right));

  const lines = [
    MANAGED_START,
    `[mcp_servers.${SERVER_NAME}]`,
    `command = ${tomlString(nodeCommand)}`,
    `args = [${tomlString(launcherPath)}]`,
    `cwd = ${tomlString(cwd)}`,
    "startup_timeout_sec = 20",
    "tool_timeout_sec = 120",
    "required = true",
    'default_tools_approval_mode = "writes"',
    "",
    `[mcp_servers.${SERVER_NAME}.env]`,
  ];

  for (const [name, value] of sortedEnv) {
    lines.push(`${name} = ${tomlString(String(value))}`);
  }
  lines.push(MANAGED_END);
  return lines.join("\n");
}

function mergeManagedBlock(original, block) {
  const content = String(original ?? "").replace(/\r\n/g, "\n");
  const start = content.indexOf(MANAGED_START);
  const end = content.indexOf(MANAGED_END);

  if ((start === -1) !== (end === -1) || (start !== -1 && end < start)) {
    throw new Error(
      "The existing QA Review managed block is incomplete. Remove the damaged marker block and run the command again.",
    );
  }

  if (start !== -1) {
    const afterEnd = end + MANAGED_END.length;
    const prefix = content.slice(0, start).replace(/\s*$/, "");
    const suffix = content.slice(afterEnd).replace(/^\s*/, "");
    return [prefix, block, suffix].filter(Boolean).join("\n\n") + "\n";
  }

  const unmanagedServer = new RegExp(
    `^\\s*\\[mcp_servers\\.${SERVER_NAME.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\.env)?\\]`,
    "m",
  );
  if (unmanagedServer.test(content)) {
    throw new Error(
      `An unmanaged [mcp_servers.${SERVER_NAME}] entry already exists. Rename or remove it before using the extension-managed configuration.`,
    );
  }

  const prefix = content.replace(/\s*$/, "");
  return (prefix ? `${prefix}\n\n` : "") + block + "\n";
}

module.exports = {
  MANAGED_START,
  MANAGED_END,
  SERVER_NAME,
  tomlString,
  createCodexBlock,
  mergeManagedBlock,
};
