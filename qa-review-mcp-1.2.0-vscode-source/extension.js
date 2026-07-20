"use strict";

const vscode = require("vscode");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");
const {
  createCodexBlock,
  mergeManagedBlock,
} = require("./lib/codex-config.js");
const extensionPackage = require("./package.json");

const execFileAsync = promisify(execFile);
const PROVIDER_ID = "qaReview";
const SERVER_VERSION = extensionPackage.version;
const OUTPUT_NAME = "QA Review MCP";
const MCP_PROTOCOL_VERSION = "2025-11-25";

let output;
let runtimePromise;
let definitionsChangedEmitter;

async function activate(context) {
  output = vscode.window.createOutputChannel(OUTPUT_NAME);
  context.subscriptions.push(output);

  const runtime = await ensureRuntime(context);
  registerMcpProvider(context, runtime);

  context.subscriptions.push(
    vscode.commands.registerCommand("qaReview.configureCodex", () => configureCodex(context)),
    vscode.commands.registerCommand("qaReview.verifySetup", () => verifySetup(context)),
    vscode.commands.registerCommand("qaReview.openManifest", () => openManifest(context)),
    vscode.commands.registerCommand("qaReview.installChromium", () => installChromium(context)),
  );

  output.appendLine(`QA Review MCP ${SERVER_VERSION} activated.`);
  output.appendLine(`Bundled runtime launcher: ${runtime.launcherPath}`);
}

function deactivate() {
  definitionsChangedEmitter?.dispose();
}

function registerMcpProvider(context, runtime) {
  if (!vscode.lm?.registerMcpServerDefinitionProvider || !vscode.McpStdioServerDefinition) {
    throw new Error(
      "This VS Code build does not expose the stable MCP extension API. Update VS Code and reload the window.",
    );
  }

  definitionsChangedEmitter = new vscode.EventEmitter();
  context.subscriptions.push(definitionsChangedEmitter);

  const provider = {
    onDidChangeMcpServerDefinitions: definitionsChangedEmitter.event,
    provideMcpServerDefinitions: async () => {
      const folders = vscode.workspace.workspaceFolders ?? [];
      return folders.map((folder) => createMcpDefinition(folder, runtime));
    },
    resolveMcpServerDefinition: async (definition) => definition,
  };

  context.subscriptions.push(
    vscode.lm.registerMcpServerDefinitionProvider(PROVIDER_ID, provider),
    vscode.workspace.onDidChangeWorkspaceFolders(() => definitionsChangedEmitter.fire()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("qaReview")) definitionsChangedEmitter.fire();
    }),
  );
}

function createMcpDefinition(folder, runtime) {
  const env = {
    ...buildServerEnvironment(folder),
    ELECTRON_RUN_AS_NODE: "1",
  };
  const definition = new vscode.McpStdioServerDefinition(
    `QA Review (${folder.name})`,
    process.execPath,
    [runtime.launcherPath],
    env,
    SERVER_VERSION,
  );
  definition.cwd = folder.uri;
  return definition;
}

function buildServerEnvironment(folder) {
  const config = vscode.workspace.getConfiguration("qaReview", folder.uri);
  const workspacePath = folder.uri.fsPath;
  const manifestPath = resolveSettingPath(
    workspacePath,
    config.get("manifestPath", "qa-baselines.json"),
    "qaReview.manifestPath",
  );
  const baselinesDirectory = resolveSettingPath(
    workspacePath,
    config.get("baselinesDirectory", "baselines"),
    "qaReview.baselinesDirectory",
  );
  const browserExecutable = String(config.get("browserExecutable", "")).trim();

  const env = {
    QA_WORKSPACE_ROOT: workspacePath,
    QA_WORKSPACE_FOLDER: workspacePath,
    QA_BASELINES_FILE: manifestPath,
    QA_BASELINES_DIR: baselinesDirectory,
    QA_BASE_URL: String(config.get("baseUrl", "http://localhost:8080")),
    QA_ALLOWED_HOSTS: String(
      config.get("allowedHosts", "localhost,127.0.0.1,::1,[::1]"),
    ),
    QA_REQUIRE_FIGMA_BASELINES: config.get("requireFigmaBaselines", true) ? "1" : "0",
    QA_ALLOW_PRIVATE_BASELINE_URLS: config.get("allowPrivateBaselineUrls", false)
      ? "1"
      : "0",
  };
  if (browserExecutable) env.QA_BROWSER_EXECUTABLE = browserExecutable;
  return env;
}

function resolveSettingPath(workspacePath, configured, settingName) {
  const value = String(configured ?? "").trim();
  if (!value) throw new Error(`${settingName} must not be empty.`);

  const workspaceRoot = path.resolve(workspacePath);
  const target = path.isAbsolute(value) ? path.normalize(value) : path.resolve(workspaceRoot, value);
  const relative = path.relative(workspaceRoot, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`${settingName} must stay inside the active workspace: ${workspaceRoot}.`);
  }
  return target;
}

async function ensureRuntime(context) {
  if (runtimePromise) return runtimePromise;
  runtimePromise = installRuntime(context).catch((error) => {
    runtimePromise = undefined;
    throw error;
  });
  return runtimePromise;
}

async function installRuntime(context) {
  const storageRoot = context.globalStorageUri.fsPath;
  const runtimeDir = path.join(storageRoot, `runtime-${SERVER_VERSION}`);
  const markerPath = path.join(runtimeDir, ".qa-review-runtime.json");
  await fsp.mkdir(storageRoot, { recursive: true });

  let validRuntime = false;
  try {
    const marker = JSON.parse(await fsp.readFile(markerPath, "utf8"));
    validRuntime =
      marker.version === SERVER_VERSION &&
      fs.existsSync(path.join(runtimeDir, "dist", "index.js")) &&
      fs.existsSync(path.join(runtimeDir, "node_modules", "@modelcontextprotocol", "sdk"));
  } catch {
    validRuntime = false;
  }

  if (!validRuntime) {
    const source = context.asAbsolutePath("server");
    if (!fs.existsSync(path.join(source, "dist", "index.js"))) {
      throw new Error("The extension package is missing its bundled QA Review MCP runtime.");
    }

    const temporary = path.join(
      storageRoot,
      `.runtime-${SERVER_VERSION}-${crypto.randomUUID()}.tmp`,
    );
    await fsp.rm(temporary, { recursive: true, force: true });
    await fsp.cp(source, temporary, { recursive: true, force: true, dereference: true });
    await fsp.writeFile(
      path.join(temporary, ".qa-review-runtime.json"),
      `${JSON.stringify({ version: SERVER_VERSION }, null, 2)}\n`,
      { mode: 0o644 },
    );
    await fsp.rm(runtimeDir, { recursive: true, force: true });
    await fsp.rename(temporary, runtimeDir);
  }

  const entryPath = path.join(runtimeDir, "dist", "index.js");
  const pointerPath = path.join(storageRoot, "active-runtime.json");
  const launcherPath = path.join(storageRoot, "launch.cjs");
  await atomicWrite(
    pointerPath,
    `${JSON.stringify({ version: SERVER_VERSION, entryPath }, null, 2)}\n`,
    0o600,
  );
  await atomicWrite(launcherPath, launcherSource(), 0o700);

  return { storageRoot, runtimeDir, entryPath, pointerPath, launcherPath };
}

function launcherSource() {
  return `"use strict";\n` +
    `const fs = require("node:fs");\n` +
    `const path = require("node:path");\n` +
    `const { pathToFileURL } = require("node:url");\n` +
    `try {\n` +
    `  const pointer = JSON.parse(fs.readFileSync(path.join(__dirname, "active-runtime.json"), "utf8"));\n` +
    `  if (!path.isAbsolute(pointer.entryPath)) throw new Error("Invalid QA Review runtime pointer");\n` +
    `  const workspace = process.env.QA_WORKSPACE_FOLDER;\n` +
    `  if (workspace && fs.existsSync(workspace)) process.chdir(workspace);\n` +
    `  import(pathToFileURL(pointer.entryPath).href).catch((error) => {\n` +
    `    console.error(error instanceof Error ? error.stack || error.message : String(error));\n` +
    `    process.exit(1);\n` +
    `  });\n` +
    `} catch (error) {\n` +
    `  console.error(error instanceof Error ? error.stack || error.message : String(error));\n` +
    `  process.exit(1);\n` +
    `}\n`;
}

async function configureCodex(context) {
  await runCommand("Configure Codex", async () => {
    const folder = await pickWorkspaceFolder();
    assertTrustedWorkspace();
    const runtime = await ensureRuntime(context);
    const nodeCommand = String(
      vscode.workspace.getConfiguration("qaReview", folder.uri).get("codexNodePath", "node"),
    ).trim();
    await assertNode20(nodeCommand, folder.uri.fsPath);

    const env = buildServerEnvironment(folder);
    await probeMcpServer(nodeCommand, runtime.launcherPath, folder.uri.fsPath, env);

    const codexDirectory = path.join(folder.uri.fsPath, ".codex");
    const configPath = path.join(codexDirectory, "config.toml");
    await fsp.mkdir(codexDirectory, { recursive: true });
    const current = await readUtf8IfExists(configPath);
    const block = createCodexBlock({
      nodeCommand,
      launcherPath: runtime.launcherPath,
      cwd: folder.uri.fsPath,
      env,
    });
    const updated = mergeManagedBlock(current, block);
    await atomicWrite(configPath, updated, 0o600);

    output.appendLine(`Codex configuration updated: ${configPath}`);
    const action = await vscode.window.showInformationMessage(
      "QA Review is configured for Codex. Restart the Codex IDE extension; Codex CLI can verify it with `codex mcp list`.",
      "Open config",
    );
    if (action === "Open config") await openFile(configPath);
  });
}

async function verifySetup(context) {
  await runCommand("Verify setup", async () => {
    const folder = await pickWorkspaceFolder();
    assertTrustedWorkspace();
    const runtime = await ensureRuntime(context);
    const config = vscode.workspace.getConfiguration("qaReview", folder.uri);
    const nodeCommand = String(config.get("codexNodePath", "node")).trim();
    const nodeVersion = await assertNode20(nodeCommand, folder.uri.fsPath);
    const env = buildServerEnvironment(folder);
    const tools = await probeMcpServer(
      nodeCommand,
      runtime.launcherPath,
      folder.uri.fsPath,
      env,
    );

    const manifestExists = fs.existsSync(env.QA_BASELINES_FILE);
    const browser = findBrowserExecutable(runtime.runtimeDir, env.QA_BROWSER_EXECUTABLE);

    output.show(true);
    output.appendLine("");
    output.appendLine(`Workspace: ${folder.uri.fsPath}`);
    output.appendLine(`Node: ${nodeVersion} (${nodeCommand})`);
    output.appendLine(`MCP tools: ${tools.join(", ")}`);
    output.appendLine(
      `Manifest: ${env.QA_BASELINES_FILE}${manifestExists ? " (present)" : " (will be created by QA_STORE_BASELINE)"}`,
    );
    output.appendLine(
      browser
        ? `Browser: ${browser}`
        : "Browser: not found; run “QA Review: Install Playwright Chromium” or set qaReview.browserExecutable.",
    );

    if (browser) {
      vscode.window.showInformationMessage(
        `QA Review MCP is ready for Copilot and Codex. Tools: ${tools.join(", ")}.`,
      );
    } else {
      vscode.window.showWarningMessage(
        "The MCP server initializes correctly, but Chromium was not found. Install it before running QA_REVIEW.",
      );
    }
  });
}

async function openManifest(context) {
  await runCommand("Open manifest", async () => {
    const folder = await pickWorkspaceFolder();
    assertTrustedWorkspace();
    await ensureRuntime(context);
    const env = buildServerEnvironment(folder);
    const manifestPath = env.QA_BASELINES_FILE;
    const directory = path.dirname(manifestPath);
    await fsp.mkdir(directory, { recursive: true });

    if (!fs.existsSync(manifestPath)) {
      const template = path.join(context.extensionPath, "templates", "qa-baselines.example.json");
      await fsp.copyFile(template, manifestPath);
    }

    const schemaTarget = path.join(directory, "qa-baselines.schema.json");
    if (!fs.existsSync(schemaTarget)) {
      const schemaSource = path.join(context.extensionPath, "templates", "qa-baselines.schema.json");
      await fsp.copyFile(schemaSource, schemaTarget);
    }
    await openFile(manifestPath);
  });
}

async function installChromium(context) {
  await runCommand("Install Chromium", async () => {
    const folder = await pickWorkspaceFolder();
    assertTrustedWorkspace();
    const runtime = await ensureRuntime(context);
    const nodeCommand = String(
      vscode.workspace.getConfiguration("qaReview", folder.uri).get("codexNodePath", "node"),
    ).trim();
    await assertNode20(nodeCommand, folder.uri.fsPath);
    const cliPath = path.join(runtime.runtimeDir, "node_modules", "playwright", "cli.js");
    if (!fs.existsSync(cliPath)) throw new Error("Bundled Playwright CLI was not found.");

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: "Installing Playwright Chromium for QA Review",
        cancellable: true,
      },
      (_progress, token) =>
        spawnAndWait(nodeCommand, [cliPath, "install", "chromium"], {
          cwd: folder.uri.fsPath,
          token,
        }),
    );
    vscode.window.showInformationMessage("Playwright Chromium is installed for QA Review.");
  });
}

async function runCommand(label, operation) {
  try {
    await operation();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    output?.appendLine(`${label} failed: ${message}`);
    output?.show(true);
    vscode.window.showErrorMessage(`QA Review: ${message}`);
  }
}

function assertTrustedWorkspace() {
  if (!vscode.workspace.isTrusted) {
    throw new Error("Trust this workspace before launching QA Review or writing baseline configuration.");
  }
}

async function pickWorkspaceFolder() {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length === 0) throw new Error("Open a filesystem-backed workspace folder first.");
  if (folders.length === 1) return folders[0];

  const selected = await vscode.window.showQuickPick(
    folders.map((folder) => ({ label: folder.name, description: folder.uri.fsPath, folder })),
    { placeHolder: "Select the workspace for QA Review" },
  );
  if (!selected) throw new Error("No workspace was selected.");
  return selected.folder;
}

async function assertNode20(command, cwd) {
  let stdout;
  try {
    ({ stdout } = await execFileAsync(command, ["--version"], {
      cwd,
      timeout: 10_000,
      windowsHide: true,
      encoding: "utf8",
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Could not run the configured Codex Node.js executable ${JSON.stringify(command)}: ${message}`,
    );
  }
  const version = String(stdout).trim();
  const major = Number.parseInt(version.match(/^v?(\d+)/)?.[1] ?? "", 10);
  if (!Number.isInteger(major) || major < 20) {
    throw new Error(`QA Review requires Node.js 20 or newer for Codex; found ${version || "unknown"}.`);
  }
  return version;
}

async function probeMcpServer(command, launcherPath, cwd, serverEnv) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [launcherPath], {
      cwd,
      env: { ...process.env, ...serverEnv },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdoutBuffer = "";
    let stderr = "";
    let initialized = false;
    let settled = false;

    const timer = setTimeout(() => finish(new Error("MCP initialization timed out.")), 15_000);

    function send(message) {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    }

    function finish(error, tools) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdin.end();
      child.kill();
      if (error) reject(error);
      else resolve(tools);
    }

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-8_000);
    });
    child.stdout.on("data", (chunk) => {
      stdoutBuffer += chunk;
      while (stdoutBuffer.includes("\n")) {
        const newline = stdoutBuffer.indexOf("\n");
        const line = stdoutBuffer.slice(0, newline).trim();
        stdoutBuffer = stdoutBuffer.slice(newline + 1);
        if (!line) continue;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          finish(new Error(`MCP server returned non-JSON stdout: ${line.slice(0, 300)}`));
          return;
        }

        if (message.id === 1) {
          if (message.error) {
            finish(new Error(`MCP initialize failed: ${JSON.stringify(message.error)}`));
            return;
          }
          initialized = true;
          send({ jsonrpc: "2.0", method: "notifications/initialized" });
          send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
        } else if (message.id === 2) {
          if (message.error) {
            finish(new Error(`MCP tools/list failed: ${JSON.stringify(message.error)}`));
            return;
          }
          const tools = Array.isArray(message.result?.tools)
            ? message.result.tools.map((tool) => String(tool.name)).sort()
            : [];
          const required = ["QA_REVIEW", "QA_STORE_BASELINE"];
          if (!required.every((name) => tools.includes(name))) {
            finish(new Error(`MCP server did not expose the required tools; found: ${tools.join(", ")}.`));
            return;
          }
          finish(undefined, tools);
        }
      }
    });
    child.on("error", (error) => finish(error));
    child.on("exit", (code, signal) => {
      if (!settled) {
        const detail = stderr.trim() || `exit code ${code ?? "unknown"}, signal ${signal ?? "none"}`;
        finish(
          new Error(
            `${initialized ? "MCP server exited before tools/list completed" : "MCP server failed to initialize"}: ${detail}`,
          ),
        );
      }
    });

    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "qa-review-vscode-verifier", version: SERVER_VERSION },
      },
    });
  });
}

function findBrowserExecutable(runtimeDir, configured) {
  const candidates = [];
  if (configured) candidates.push(configured);
  try {
    const playwright = require(path.join(runtimeDir, "node_modules", "playwright"));
    candidates.push(playwright.chromium.executablePath());
  } catch {
    // The MCP probe already reports a missing runtime package; browser lookup is best effort.
  }
  if (process.platform === "linux") {
    candidates.push(
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    );
  } else if (process.platform === "win32") {
    const programFiles = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA]
      .filter(Boolean);
    for (const root of programFiles) {
      candidates.push(
        path.join(root, "Google", "Chrome", "Application", "chrome.exe"),
        path.join(root, "Chromium", "Application", "chrome.exe"),
      );
    }
  }
  return candidates.find((candidate) => candidate && fs.existsSync(candidate));
}

async function spawnAndWait(command, args, { cwd, token }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => output.append(String(chunk)));
    child.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-8_000);
      output.append(String(chunk));
    });
    const cancellation = token.onCancellationRequested(() => child.kill());
    child.on("error", (error) => {
      cancellation.dispose();
      reject(error);
    });
    child.on("exit", (code, signal) => {
      cancellation.dispose();
      if (token.isCancellationRequested) {
        reject(new Error("Chromium installation was cancelled."));
      } else if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `Playwright Chromium installation failed (${signal ?? `exit ${code}`}). ${stderr.trim()}`,
          ),
        );
      }
    });
  });
}

async function openFile(filePath) {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
  await vscode.window.showTextDocument(document);
}

async function readUtf8IfExists(filePath) {
  try {
    return await fsp.readFile(filePath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return "";
    throw error;
  }
}

async function atomicWrite(target, data, mode) {
  const directory = path.dirname(target);
  await fsp.mkdir(directory, { recursive: true });
  const temporary = path.join(directory, `.${path.basename(target)}.${crypto.randomUUID()}.tmp`);
  const backup = path.join(directory, `.${path.basename(target)}.${crypto.randomUUID()}.bak`);
  await fsp.writeFile(temporary, data, { mode });

  try {
    await fsp.rename(temporary, target);
    await fsp.chmod(target, mode).catch(() => undefined);
    return;
  } catch (error) {
    if (!error || !["EEXIST", "EPERM", "ENOTEMPTY"].includes(error.code)) {
      await fsp.rm(temporary, { force: true });
      throw error;
    }
  }

  let moved = false;
  try {
    try {
      await fsp.rename(target, backup);
      moved = true;
    } catch (error) {
      if (!error || error.code !== "ENOENT") throw error;
    }
    await fsp.rename(temporary, target);
    await fsp.chmod(target, mode).catch(() => undefined);
    if (moved) await fsp.rm(backup, { force: true });
  } catch (error) {
    await fsp.rm(temporary, { force: true });
    if (moved) await fsp.rename(backup, target).catch(() => undefined);
    throw error;
  }
}

module.exports = { activate, deactivate };
