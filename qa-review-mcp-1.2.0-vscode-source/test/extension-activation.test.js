"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

class Disposable {
  dispose() {}
}

class MockEventEmitter {
  constructor() {
    this.event = () => new Disposable();
  }
  fire() {}
  dispose() {}
}

class MockMcpStdioServerDefinition {
  constructor(label, command, args, env, version) {
    this.label = label;
    this.command = command;
    this.args = args;
    this.env = env;
    this.version = version;
  }
}

test("activation registers a workspace-scoped MCP provider for Copilot", async () => {
  const root = path.resolve(__dirname, "..");
  const temporary = await fsp.mkdtemp(path.join(os.tmpdir(), "qa-review-extension-"));
  const workspacePath = path.join(temporary, "workspace");
  const storagePath = path.join(temporary, "storage");
  await fsp.mkdir(workspacePath, { recursive: true });

  let registeredProvider;
  let registeredProviderId;
  const commands = new Map();
  const folder = { name: "workspace", uri: { fsPath: workspacePath } };
  const mockVscode = {
    EventEmitter: MockEventEmitter,
    McpStdioServerDefinition: MockMcpStdioServerDefinition,
    lm: {
      registerMcpServerDefinitionProvider(id, provider) {
        registeredProviderId = id;
        registeredProvider = provider;
        return new Disposable();
      },
    },
    commands: {
      registerCommand(name, callback) {
        commands.set(name, callback);
        return new Disposable();
      },
    },
    workspace: {
      workspaceFolders: [folder],
      isTrusted: true,
      getConfiguration() {
        return { get: (_name, fallback) => fallback };
      },
      onDidChangeWorkspaceFolders() {
        return new Disposable();
      },
      onDidChangeConfiguration() {
        return new Disposable();
      },
    },
    window: {
      createOutputChannel() {
        return {
          append() {},
          appendLine() {},
          show() {},
          dispose() {},
        };
      },
    },
    Uri: { file: (fsPath) => ({ fsPath }) },
    ProgressLocation: { Notification: 15 },
  };

  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === "vscode") return mockVscode;
    return originalLoad.call(this, request, parent, isMain);
  };

  let extension;
  try {
    const extensionPath = path.join(root, "extension.js");
    delete require.cache[extensionPath];
    extension = require(extensionPath);
    const context = {
      globalStorageUri: { fsPath: storagePath },
      extensionPath: root,
      asAbsolutePath: (relative) => path.join(root, relative),
      subscriptions: [],
    };
    await extension.activate(context);

    assert.equal(registeredProviderId, "qaReview");
    assert.ok(registeredProvider);
    const definitions = await registeredProvider.provideMcpServerDefinitions();
    assert.equal(definitions.length, 1);
    const definition = definitions[0];
    assert.equal(definition.label, "QA Review (workspace)");
    assert.equal(definition.command, process.execPath);
    assert.equal(definition.version, "1.2.0");
    assert.equal(definition.cwd, folder.uri);
    assert.equal(definition.env.QA_REQUIRE_FIGMA_BASELINES, "1");
    assert.equal(definition.env.QA_BASELINES_FILE, path.join(workspacePath, "qa-baselines.json"));
    assert.equal(definition.env.ELECTRON_RUN_AS_NODE, "1");
    assert.equal(definition.args.length, 1);
    assert.equal(fs.existsSync(definition.args[0]), true);
    assert.equal(fs.existsSync(path.join(storagePath, "active-runtime.json")), true);
    assert.deepEqual(
      [...commands.keys()].sort(),
      [
        "qaReview.configureCodex",
        "qaReview.installChromium",
        "qaReview.openManifest",
        "qaReview.verifySetup",
      ],
    );
  } finally {
    Module._load = originalLoad;
    extension?.deactivate();
    await fsp.rm(temporary, { recursive: true, force: true });
  }
});
