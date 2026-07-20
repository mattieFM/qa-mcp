import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { PNG } from "pngjs";
import type {
  FigmaMcpBaselineSource,
  QaStoreBaselineInput,
} from "./schemas.js";

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface FigmaHandoffDependencies {
  fetchImpl?: FetchLike;
  now?: () => Date;
  assertRemoteUrl?: (url: URL) => Promise<void>;
}

export interface FigmaMcpPngHandoff {
  png: Buffer;
  source: FigmaMcpBaselineSource;
}

export interface FigmaNodeReference {
  figmaUrl: string;
  fileKey: string;
  nodeId: string;
  version?: string;
}

const FILE_TYPES = new Set(["design", "file", "proto", "board", "slides", "make"]);
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_REDIRECTS = 5;

/**
 * Consumes, but never requests, Figma design data. The caller must first use
 * its attached Figma MCP server and pass the returned PNG bytes or temporary URL.
 */
export async function consumeFigmaMcpPng(
  input: QaStoreBaselineInput,
  dependencies: FigmaHandoffDependencies = {},
): Promise<FigmaMcpPngHandoff> {
  const reference = parseFigmaNodeReference(input.figmaUrl, input.nodeId, input.version);
  const maxBytes = readPositiveIntegerEnv("QA_MAX_BASELINE_BYTES", 100 * 1024 * 1024);

  let png: Buffer;
  let delivery: "inline-base64" | "temporary-url";
  let assetHost: string | undefined;

  if (input.pngBase64 !== undefined) {
    png = decodeBase64Png(input.pngBase64, maxBytes);
    delivery = "inline-base64";
  } else if (input.pngUrl !== undefined) {
    const result = await downloadTemporaryPng(input.pngUrl, maxBytes, dependencies);
    png = result.png;
    assetHost = result.assetHost;
    delivery = "temporary-url";
  } else {
    // The Zod input schema prevents this path, but keeping this check makes the
    // core function safe when called directly in tests or by another module.
    throw new Error("Provide exactly one PNG handoff from Figma MCP.");
  }

  const dimensions = validatePng(png);
  const sha256 = createHash("sha256").update(png).digest("hex");
  const source: FigmaMcpBaselineSource = {
    provider: "figma-mcp",
    figmaUrl: reference.figmaUrl,
    fileKey: reference.fileKey,
    nodeId: reference.nodeId,
    ...(reference.version ? { version: reference.version } : {}),
    format: "png",
    delivery,
    ...(assetHost ? { assetHost } : {}),
    storedAt: (dependencies.now ?? (() => new Date()))().toISOString(),
    sha256,
    width: dimensions.width,
    height: dimensions.height,
  };

  return { png, source };
}

export function parseFigmaNodeReference(
  rawUrl: string,
  explicitNodeId?: string,
  explicitVersion?: string,
): FigmaNodeReference {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("figmaUrl must be a valid Figma URL.");
  }

  if (url.protocol !== "https:") {
    throw new Error("figmaUrl must use https://.");
  }
  if (url.username || url.password) {
    throw new Error("figmaUrl must not contain credentials.");
  }

  const hostname = url.hostname.toLowerCase();
  const government = hostname === "figma-gov.com" || hostname.endsWith(".figma-gov.com");
  const commercial = hostname === "figma.com" || hostname.endsWith(".figma.com");
  if (!commercial && !government) {
    throw new Error("figmaUrl must be an HTTPS URL hosted by figma.com or figma-gov.com.");
  }

  const segments = url.pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => decodeURIComponent(segment));
  const typeIndex = segments.findIndex((segment) => FILE_TYPES.has(segment.toLowerCase()));
  const fileType = typeIndex >= 0 ? segments[typeIndex] : undefined;
  const fileKey = typeIndex >= 0 ? segments[typeIndex + 1] : undefined;
  if (!fileType || !fileKey || !/^[A-Za-z0-9_-]{6,256}$/.test(fileKey)) {
    throw new Error(
      "Could not read a Figma file key from figmaUrl. Use a copied file or selection link.",
    );
  }

  const urlNodeIdRaw = url.searchParams.get("node-id")?.trim();
  const urlNodeId = urlNodeIdRaw ? normalizeNodeId(urlNodeIdRaw) : undefined;
  const suppliedNodeId = explicitNodeId ? normalizeNodeId(explicitNodeId) : undefined;
  if (urlNodeId && suppliedNodeId && urlNodeId !== suppliedNodeId) {
    throw new Error("nodeId does not match the node-id in figmaUrl.");
  }
  const nodeId = suppliedNodeId ?? urlNodeId;
  if (!nodeId) {
    throw new Error(
      "A Figma node ID is required. Copy the approved selection link or provide nodeId.",
    );
  }

  const urlVersion = url.searchParams.get("version-id")?.trim() || undefined;
  if (urlVersion && explicitVersion && urlVersion !== explicitVersion) {
    throw new Error("version does not match the version-id in figmaUrl.");
  }
  const version = explicitVersion ?? urlVersion;
  if (version && !/^[A-Za-z0-9:_-]{1,256}$/.test(version)) {
    throw new Error("Figma version ID is invalid.");
  }

  const canonical = new URL(url.origin);
  canonical.pathname = `/${fileType}/${fileKey}`;
  canonical.searchParams.set("node-id", nodeId);
  if (version) canonical.searchParams.set("version-id", version);

  return {
    figmaUrl: canonical.toString(),
    fileKey,
    nodeId,
    ...(version ? { version } : {}),
  };
}

function normalizeNodeId(raw: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw.trim());
  } catch {
    throw new Error("Figma node ID is invalid.");
  }
  const commonLinkForm = decoded.match(/^(\d+)-(\d+)$/);
  const normalized = commonLinkForm ? `${commonLinkForm[1]}:${commonLinkForm[2]}` : decoded;
  if (!/^[A-Za-z0-9:;._-]{1,256}$/.test(normalized)) {
    throw new Error("Figma node ID is invalid.");
  }
  return normalized;
}

function decodeBase64Png(raw: string, maxBytes: number): Buffer {
  let encoded = raw.trim();
  if (/^data:/i.test(encoded)) {
    const match = encoded.match(/^data:image\/png;base64,([\s\S]+)$/i);
    if (!match?.[1]) {
      throw new Error("pngBase64 data URI must be data:image/png;base64,....");
    }
    encoded = match[1];
  }

  encoded = encoded.replace(/\s+/g, "");
  if (!encoded || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) {
    throw new Error("pngBase64 is not valid standard base64.");
  }
  if (encoded.length % 4 === 1) {
    throw new Error("pngBase64 has an invalid length.");
  }

  const estimatedBytes = Math.ceil((encoded.length * 3) / 4);
  if (estimatedBytes > maxBytes + 2) {
    throw new Error(`Figma MCP PNG exceeds QA_MAX_BASELINE_BYTES=${maxBytes}.`);
  }

  const padded = encoded.padEnd(encoded.length + ((4 - (encoded.length % 4)) % 4), "=");
  const buffer = Buffer.from(padded, "base64");
  if (buffer.length > maxBytes) {
    throw new Error(`Figma MCP PNG exceeds QA_MAX_BASELINE_BYTES=${maxBytes}.`);
  }
  return buffer;
}

async function downloadTemporaryPng(
  rawUrl: string,
  maxBytes: number,
  dependencies: FigmaHandoffDependencies,
): Promise<{ png: Buffer; assetHost: string }> {
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const validateUrl = dependencies.assertRemoteUrl ?? assertSafeRemoteAssetUrl;
  let current = parseTemporaryUrl(rawUrl);

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    await validateUrl(current);
    const timeoutMs = readPositiveIntegerEnv("QA_BASELINE_DOWNLOAD_TIMEOUT_MS", 30_000);
    let response: Response;
    try {
      response = await fetchImpl(current, {
        method: "GET",
        headers: { Accept: "image/png" },
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not download the temporary Figma MCP PNG: ${message}`);
    }

    if (isRedirect(response.status)) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error("Temporary Figma MCP PNG redirect did not include a Location header.");
      }
      if (redirectCount === MAX_REDIRECTS) {
        throw new Error(`Temporary Figma MCP PNG exceeded ${MAX_REDIRECTS} redirects.`);
      }
      current = parseTemporaryUrl(new URL(location, current).toString());
      continue;
    }

    const body = await readLimitedBody(response, maxBytes);
    if (!response.ok) {
      throw new Error(
        `Temporary Figma MCP PNG download failed with HTTP ${response.status} ${response.statusText}.`,
      );
    }
    return { png: body, assetHost: current.hostname };
  }

  throw new Error("Temporary Figma MCP PNG redirect handling failed.");
}

function parseTemporaryUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("pngUrl must be a valid URL returned by Figma MCP.");
  }
  if (url.protocol !== "https:") {
    throw new Error("pngUrl must use HTTPS. Use pngBase64 for a local Figma MCP response.");
  }
  if (url.username || url.password) {
    throw new Error("pngUrl must not contain URL credentials.");
  }
  return url;
}

async function assertSafeRemoteAssetUrl(url: URL): Promise<void> {
  if (isTruthy(process.env.QA_ALLOW_PRIVATE_BASELINE_URLS)) return;

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error(
      "pngUrl resolves to a local hostname. Use pngBase64, or explicitly set QA_ALLOW_PRIVATE_BASELINE_URLS=1 in a trusted environment.",
    );
  }

  const literalType = isIP(hostname);
  if (literalType !== 0) {
    if (isPrivateAddress(hostname)) {
      throw new Error("pngUrl points to a private or non-routable address.");
    }
    return;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not resolve pngUrl host ${JSON.stringify(hostname)}: ${message}`);
  }
  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new Error("pngUrl resolves to a private or non-routable address.");
  }
}

function isPrivateAddress(raw: string): boolean {
  const address = raw.toLowerCase().split("%")[0] ?? raw.toLowerCase();
  if (address.includes(".")) {
    const mapped = address.match(/(?:^|:)(\d+\.\d+\.\d+\.\d+)$/)?.[1];
    return isPrivateIpv4(mapped ?? address);
  }

  if (address === "::" || address === "::1") return true;
  const firstText = address.split(":")[0] || "0";
  const first = Number.parseInt(firstText, 16);
  if (!Number.isFinite(first)) return true;
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10
  if ((first & 0xff00) === 0xff00) return true; // multicast
  if (address.startsWith("2001:db8:")) return true; // documentation range
  return false;
}

function isPrivateIpv4(raw: string): boolean {
  const parts = raw.split(".").map(Number);
  if (parts.length !== 4 || parts.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) {
    return true;
  }
  const [a = 0, b = 0] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function validatePng(buffer: Buffer): { width: number; height: number } {
  if (buffer.length < 24 || !buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error("The Figma MCP handoff is not a PNG.");
  }

  const headerWidth = buffer.readUInt32BE(16);
  const headerHeight = buffer.readUInt32BE(20);
  assertPixelBudget(headerWidth, headerHeight);

  let png: PNG;
  try {
    png = PNG.sync.read(buffer);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Figma MCP PNG validation failed: ${message}`);
  }
  if (png.width !== headerWidth || png.height !== headerHeight) {
    throw new Error("Figma MCP PNG dimensions are inconsistent.");
  }
  return { width: png.width, height: png.height };
}

function assertPixelBudget(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error("Figma MCP PNG has invalid dimensions.");
  }
  const maxPixels = readPositiveIntegerEnv("QA_MAX_PIXELS", 25_000_000);
  const pixels = width * height;
  if (!Number.isSafeInteger(pixels) || pixels > maxPixels) {
    throw new Error(
      `Figma MCP PNG is ${width}x${height} (${pixels} pixels), exceeding QA_MAX_PIXELS=${maxPixels}.`,
    );
  }
}

async function readLimitedBody(response: Response, maxBytes: number): Promise<Buffer> {
  const announced = Number(response.headers.get("content-length"));
  if (Number.isFinite(announced) && announced > maxBytes) {
    throw new Error(`Figma MCP PNG exceeds QA_MAX_BASELINE_BYTES=${maxBytes}.`);
  }
  if (!response.body) return Buffer.alloc(0);

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      total += chunk.length;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`Figma MCP PNG exceeds QA_MAX_BASELINE_BYTES=${maxBytes}.`);
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const parsed = Number(process.env[name] ?? String(fallback));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function isTruthy(value: string | undefined): boolean {
  return value !== undefined && ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}
