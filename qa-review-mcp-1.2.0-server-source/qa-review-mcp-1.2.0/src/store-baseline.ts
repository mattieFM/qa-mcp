import { createHash, randomUUID } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  stat,
  unlink,
} from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import {
  assertPathWithinWorkspace,
  displayPath,
  findManifestRoute,
  getBaselineManifestPath,
  normalizeTargetUrl,
  portableRouteKey,
  readBaselineManifest,
  resolveManifestPath,
} from "./config.js";
import {
  consumeFigmaMcpPng,
  type FigmaHandoffDependencies,
} from "./figma.js";
import {
  BaselineManifestSchema,
  type BaselineManifest,
  type QaStoreBaselineInput,
  type QaStoreBaselineOutput,
  type RouteConfig,
} from "./schemas.js";

export interface StoreBaselineResult {
  text: string;
  structured: QaStoreBaselineOutput;
}

export interface StoreBaselineDependencies extends FigmaHandoffDependencies {}

let writeQueue: Promise<void> = Promise.resolve();

export async function runQaStoreBaseline(
  input: QaStoreBaselineInput,
  dependencies: StoreBaselineDependencies = {},
): Promise<StoreBaselineResult> {
  const target = normalizeTargetUrl(input.url);

  // No filesystem mutation occurs until the Figma MCP handoff has been read and
  // validated as a complete PNG.
  const handoff = await consumeFigmaMcpPng(input, dependencies);

  return withSerializedWrite(async () => {
    const manifestPath = getBaselineManifestPath();
    const manifest = readBaselineManifest(manifestPath, { allowMissing: true });
    const existingMatch = findManifestRoute(manifest, target);
    const routeKey = existingMatch?.key ?? portableRouteKey(target);
    const previousRoute = existingMatch?.route;
    const previousSha = previousRoute
      ? await readPreviousBaselineSha(manifestPath, previousRoute)
      : undefined;

    if (previousRoute && previousSha !== handoff.source.sha256 && !input.overwrite) {
      throw new Error(
        `Route ${JSON.stringify(routeKey)} already has a different baseline. Re-fetch the approved node with Figma MCP, verify it is an intentional design change, then call QA_STORE_BASELINE with overwrite=true.`,
      );
    }

    const baselineRoot = resolve(
      process.env.QA_BASELINES_DIR ?? resolve(dirname(manifestPath), "baselines"),
    );
    assertPathWithinWorkspace(baselineRoot, "QA_BASELINES_DIR");
    await mkdir(dirname(manifestPath), { recursive: true });
    await mkdir(baselineRoot, { recursive: true });
    await assertDirectoryIsUsable(baselineRoot);

    const filename = makeContentAddressedFilename(routeKey, handoff.source.sha256);
    const baselinePath = resolve(baselineRoot, filename);
    assertDirectChild(baselineRoot, baselinePath);
    await writeImmutableBaseline(baselinePath, handoff.png, handoff.source.sha256);

    const baselineDisplayPath = displayPath(dirname(manifestPath), baselinePath);
    const updatedRoute: RouteConfig = {
      ...(previousRoute ?? {
        viewport: { width: handoff.source.width, height: handoff.source.height },
      }),
      baseline: baselineDisplayPath,
      baselineSource: handoff.source,
    };
    const updatedManifest: BaselineManifest = {
      ...manifest,
      routes: {
        ...manifest.routes,
        [routeKey]: updatedRoute,
      },
    };
    const validatedManifest = BaselineManifestSchema.parse(updatedManifest);
    const manifestBytes = Buffer.from(`${JSON.stringify(validatedManifest, null, 2)}\n`, "utf8");
    await atomicReplaceFile(manifestPath, manifestBytes, await existingMode(manifestPath, 0o644));

    const baselineChanged = previousSha !== handoff.source.sha256;
    const configuredViewport = updatedRoute.viewport ?? validatedManifest.defaults?.viewport;
    const instructions = buildInstructions(
      input.url,
      handoff.source.width,
      handoff.source.height,
      configuredViewport,
      updatedRoute.fullPage ?? validatedManifest.defaults?.fullPage ?? false,
    );

    const structured: QaStoreBaselineOutput = {
      status: "stored",
      url: target.toString(),
      routeKey,
      manifest: displayPath(process.cwd(), manifestPath),
      baseline: baselineDisplayPath,
      routeCreated: previousRoute === undefined,
      baselineChanged,
      bytes: handoff.png.length,
      source: handoff.source,
      instructions,
    };

    return {
      text: formatTextReport(structured),
      structured,
    };
  });
}

async function readPreviousBaselineSha(
  manifestPath: string,
  route: RouteConfig,
): Promise<string | undefined> {
  if (route.baselineSource?.sha256) return route.baselineSource.sha256;
  const path = resolveManifestPath(dirname(manifestPath), route.baseline);
  try {
    const metadata = await lstat(path);
    if (!metadata.isFile() || metadata.isSymbolicLink()) return undefined;
    return createHash("sha256").update(await readFile(path)).digest("hex");
  } catch (error) {
    if (isNodeError(error, "ENOENT")) return undefined;
    throw error;
  }
}

async function withSerializedWrite<T>(operation: () => Promise<T>): Promise<T> {
  const previous = writeQueue;
  let release: (() => void) | undefined;
  writeQueue = new Promise<void>((resolveQueue) => {
    release = resolveQueue;
  });

  await previous;
  try {
    return await operation();
  } finally {
    release?.();
  }
}

function makeContentAddressedFilename(routeKey: string, sha256: string): string {
  let slug = routeKey
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  if (!slug) slug = "root";
  return `${slug}--${sha256.slice(0, 16)}.png`;
}

async function writeImmutableBaseline(
  path: string,
  bytes: Buffer,
  expectedSha256: string,
): Promise<void> {
  try {
    const metadata = await lstat(path);
    if (!metadata.isFile() || metadata.isSymbolicLink()) {
      throw new Error(`Refusing to use non-regular baseline path: ${path}.`);
    }
    const current = await readFile(path);
    const currentHash = createHash("sha256").update(current).digest("hex");
    if (currentHash !== expectedSha256) {
      throw new Error(
        `Content-addressed baseline collision at ${path}; existing SHA-256 is ${currentHash}.`,
      );
    }
    return;
  } catch (error) {
    if (!isNodeError(error, "ENOENT")) throw error;
  }

  await atomicCreateFile(path, bytes, 0o644);
}

async function atomicCreateFile(path: string, bytes: Buffer, mode: number): Promise<void> {
  const directory = dirname(path);
  const temporaryPath = resolve(directory, `.${randomUUID()}.tmp`);
  const handle = await open(temporaryPath, "wx", mode);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }

  try {
    await rename(temporaryPath, path);
    await chmod(path, mode).catch(() => undefined);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    if (isNodeError(error, "EEXIST") || isNodeError(error, "EPERM")) {
      const existing = await readFile(path);
      if (Buffer.compare(existing, bytes) === 0) return;
    }
    throw error;
  }
}

async function atomicReplaceFile(path: string, bytes: Buffer, mode: number): Promise<void> {
  const directory = dirname(path);
  const id = randomUUID();
  const temporaryPath = resolve(directory, `.${id}.tmp`);
  const backupPath = resolve(directory, `.${id}.bak`);
  const handle = await open(temporaryPath, "wx", mode);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }

  try {
    await rename(temporaryPath, path);
    await chmod(path, mode).catch(() => undefined);
    return;
  } catch (error) {
    if (!isNodeError(error, "EEXIST") && !isNodeError(error, "EPERM")) {
      await unlink(temporaryPath).catch(() => undefined);
      throw error;
    }
  }

  let movedOldFile = false;
  try {
    try {
      await rename(path, backupPath);
      movedOldFile = true;
    } catch (error) {
      if (!isNodeError(error, "ENOENT")) throw error;
    }
    await rename(temporaryPath, path);
    await chmod(path, mode).catch(() => undefined);
    if (movedOldFile) await unlink(backupPath).catch(() => undefined);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    if (movedOldFile) {
      await rename(backupPath, path).catch(() => undefined);
    }
    throw error;
  }
}

async function existingMode(path: string, fallback: number): Promise<number> {
  try {
    const metadata = await stat(path);
    return metadata.mode & 0o777;
  } catch (error) {
    if (isNodeError(error, "ENOENT")) return fallback;
    throw error;
  }
}

async function assertDirectoryIsUsable(path: string): Promise<void> {
  const metadata = await lstat(path);
  if (!metadata.isDirectory()) {
    throw new Error(`QA_BASELINES_DIR is not a directory: ${path}.`);
  }
}

function assertDirectChild(root: string, target: string): void {
  const rel = relative(root, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel) || rel.includes("/") || rel.includes("\\")) {
    throw new Error(`Refusing to write baseline outside QA_BASELINES_DIR: ${target}.`);
  }
}

function buildInstructions(
  originalUrl: string,
  width: number,
  height: number,
  viewport: { width: number; height: number } | undefined,
  fullPage: boolean,
): string[] {
  const instructions = [
    `Call QA_REVIEW with url=${JSON.stringify(originalUrl)} and the required browser session state.`,
    "Treat this Figma MCP PNG as the approved source of truth. On failure, fix the browser implementation instead of replacing the baseline.",
    "To refresh the baseline later, call the attached Figma MCP server again first, then pass its new PNG handoff to QA_STORE_BASELINE with overwrite=true.",
  ];

  if (!fullPage && viewport && (viewport.width !== width || viewport.height !== height)) {
    instructions.push(
      `The PNG is ${width}x${height}, but the configured browser viewport is ${viewport.width}x${viewport.height}; align the route viewport before expecting a dimension match.`,
    );
  }
  return instructions;
}

function formatTextReport(result: QaStoreBaselineOutput): string {
  const source = result.source;
  const lines = [
    "QA_STORE_BASELINE RESULT: STORED",
    `URL: ${result.url}`,
    `Route association: ${JSON.stringify(result.routeKey)} -> ${result.baseline}`,
    `Manifest: ${result.manifest}`,
    `Figma MCP source: file=${source.fileKey}, node=${source.nodeId}, delivery=${source.delivery}`,
    `PNG: ${source.width}x${source.height}, ${result.bytes} bytes | SHA-256: ${source.sha256}`,
    `Route: ${result.routeCreated ? "created" : "updated"} | Baseline: ${result.baselineChanged ? "changed" : "unchanged"}`,
    "",
    "AGENT INSTRUCTIONS",
  ];
  result.instructions.forEach((instruction, index) => {
    lines.push(`${index + 1}. ${instruction}`);
  });
  return lines.join("\n");
}

function isNodeError(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === code;
}
