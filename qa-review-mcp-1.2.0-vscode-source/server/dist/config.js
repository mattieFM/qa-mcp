import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { BaselineManifestSchema, } from "./schemas.js";
const HARD_DEFAULTS = {
    viewport: { width: 1440, height: 900 },
    fullPage: false,
    waitUntil: "domcontentloaded",
    timeoutMs: 15_000,
    settleMs: 250,
    pixelThreshold: 0.1,
    maxDiffPercent: 0.1,
    maxRegions: 8,
    maskSelectors: [],
    colorScheme: "light",
    reducedMotion: "reduce",
    locale: "en-US",
    timezoneId: "UTC",
    ignoreHTTPSErrors: false,
};
export function normalizeTargetUrl(raw) {
    const trimmed = raw.trim();
    const baseUrl = process.env.QA_BASE_URL ?? "http://localhost:8080";
    let candidate;
    if (trimmed.startsWith("/"))
        candidate = new URL(trimmed, baseUrl).toString();
    else if (/^https?:\/\//i.test(trimmed))
        candidate = trimmed;
    else
        candidate = `http://${trimmed}`;
    let url;
    try {
        url = new URL(candidate);
    }
    catch {
        throw new Error(`Invalid QA URL: ${JSON.stringify(raw)}.`);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error("QA tools accept only http:// and https:// browser URLs.");
    }
    if (url.username || url.password) {
        throw new Error("Do not put credentials in the browser URL; use headers or httpCredentials.");
    }
    assertAllowedHost(url.hostname);
    return url;
}
export function assertAllowedHost(hostname) {
    const configured = process.env.QA_ALLOWED_HOSTS ?? "localhost,127.0.0.1,::1,[::1]";
    const allowed = configured
        .split(",")
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean);
    if (allowed.includes("*"))
        return;
    if (!allowed.includes(hostname.toLowerCase())) {
        throw new Error(`Host ${JSON.stringify(hostname)} is not allowed. Set QA_ALLOWED_HOSTS to a comma-separated allowlist (or *).`);
    }
}
export function getWorkspaceRoot() {
    const configured = process.env.QA_WORKSPACE_ROOT ?? process.env.QA_WORKSPACE_FOLDER;
    const value = configured?.trim();
    return value ? resolve(value) : undefined;
}
export function assertPathWithinWorkspace(targetPath, label) {
    const workspaceRoot = getWorkspaceRoot();
    if (!workspaceRoot)
        return;
    const target = resolve(targetPath);
    const rel = relative(workspaceRoot, target);
    if (rel.startsWith("..") || isAbsolute(rel)) {
        throw new Error(`${label} must stay inside the active QA workspace ${workspaceRoot}; received ${target}.`);
    }
}
export function getBaselineManifestPath() {
    const manifestPath = resolve(process.env.QA_BASELINES_FILE ?? resolve(process.cwd(), "qa-baselines.json"));
    assertPathWithinWorkspace(manifestPath, "QA_BASELINES_FILE");
    return manifestPath;
}
export function loadResolvedRouteConfig(url) {
    const manifestPath = getBaselineManifestPath();
    const manifest = readBaselineManifest(manifestPath);
    const match = findManifestRoute(manifest, url);
    if (!match) {
        const candidates = routeCandidates(url).map((candidate) => JSON.stringify(candidate)).join(", ");
        throw new Error(`No associated PNG baseline was found in ${manifestPath}. Add one of these route keys: ${candidates}.`);
    }
    if (isTruthy(process.env.QA_REQUIRE_FIGMA_BASELINES) && !match.route.baselineSource) {
        throw new Error(`Baseline ${JSON.stringify(match.key)} has no Figma MCP provenance. Fetch the approved node with Figma MCP, then call QA_STORE_BASELINE for this URL.`);
    }
    const waitForSelector = match.route.waitForSelector ?? manifest.defaults?.waitForSelector;
    const userAgent = match.route.userAgent ?? manifest.defaults?.userAgent;
    const merged = {
        viewport: match.route.viewport ?? manifest.defaults?.viewport ?? HARD_DEFAULTS.viewport,
        fullPage: match.route.fullPage ?? manifest.defaults?.fullPage ?? HARD_DEFAULTS.fullPage,
        waitUntil: match.route.waitUntil ?? manifest.defaults?.waitUntil ?? HARD_DEFAULTS.waitUntil,
        timeoutMs: match.route.timeoutMs ?? manifest.defaults?.timeoutMs ?? HARD_DEFAULTS.timeoutMs,
        settleMs: match.route.settleMs ?? manifest.defaults?.settleMs ?? HARD_DEFAULTS.settleMs,
        pixelThreshold: match.route.pixelThreshold ?? manifest.defaults?.pixelThreshold ?? HARD_DEFAULTS.pixelThreshold,
        maxDiffPercent: match.route.maxDiffPercent ?? manifest.defaults?.maxDiffPercent ?? HARD_DEFAULTS.maxDiffPercent,
        maxRegions: match.route.maxRegions ?? manifest.defaults?.maxRegions ?? HARD_DEFAULTS.maxRegions,
        maskSelectors: unique([
            ...(manifest.defaults?.maskSelectors ?? HARD_DEFAULTS.maskSelectors),
            ...(match.route.maskSelectors ?? []),
        ]),
        colorScheme: match.route.colorScheme ?? manifest.defaults?.colorScheme ?? HARD_DEFAULTS.colorScheme,
        reducedMotion: match.route.reducedMotion ?? manifest.defaults?.reducedMotion ?? HARD_DEFAULTS.reducedMotion,
        locale: match.route.locale ?? manifest.defaults?.locale ?? HARD_DEFAULTS.locale,
        timezoneId: match.route.timezoneId ?? manifest.defaults?.timezoneId ?? HARD_DEFAULTS.timezoneId,
        ignoreHTTPSErrors: match.route.ignoreHTTPSErrors ??
            manifest.defaults?.ignoreHTTPSErrors ??
            HARD_DEFAULTS.ignoreHTTPSErrors,
        ...(waitForSelector !== undefined ? { waitForSelector } : {}),
        ...(userAgent !== undefined ? { userAgent } : {}),
    };
    const manifestDir = dirname(manifestPath);
    const baseline = resolveManifestPath(manifestDir, match.route.baseline);
    assertPathWithinWorkspace(baseline, `Baseline for ${JSON.stringify(match.key)}`);
    if (!baseline.toLowerCase().endsWith(".png")) {
        throw new Error(`The baseline for ${JSON.stringify(match.key)} must be a PNG file.`);
    }
    if (!existsSync(baseline))
        throw new Error(`Baseline PNG not found: ${baseline}.`);
    return {
        ...merged,
        baseline,
        baselineDisplayPath: displayPath(manifestDir, baseline),
        baselineKey: match.key,
        ...(match.route.baselineSource ? { baselineSource: match.route.baselineSource } : {}),
    };
}
export function readBaselineManifest(path = getBaselineManifestPath(), options = {}) {
    if (!existsSync(path)) {
        if (options.allowMissing)
            return { routes: {} };
        throw new Error(`Baseline manifest not found: ${path}. Fetch the approved node with Figma MCP and call QA_STORE_BASELINE, or copy qa-baselines.example.json.`);
    }
    let parsedJson;
    try {
        parsedJson = JSON.parse(readFileSync(path, "utf8"));
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Could not parse baseline manifest ${path}: ${message}`);
    }
    const parsed = BaselineManifestSchema.safeParse(parsedJson);
    if (!parsed.success)
        throw new Error(`Invalid baseline manifest ${path}: ${parsed.error.message}`);
    return parsed.data;
}
export function findManifestRoute(manifest, url) {
    for (const candidate of routeCandidates(url)) {
        const route = manifest.routes[candidate];
        if (route)
            return { key: candidate, route };
    }
    return undefined;
}
export function routeCandidates(url) {
    const pathSearchHash = `${url.pathname}${url.search}${url.hash}`;
    const pathSearch = `${url.pathname}${url.search}`;
    return unique([
        url.toString(),
        `${url.origin}${pathSearchHash}`,
        pathSearchHash,
        `${url.origin}${pathSearch}`,
        pathSearch,
        url.pathname,
    ]);
}
export function portableRouteKey(url) {
    return `${url.pathname}${url.search}${url.hash}` || "/";
}
export function resolveManifestPath(manifestDir, configuredPath) {
    return isAbsolute(configuredPath) ? resolve(configuredPath) : resolve(manifestDir, configuredPath);
}
export function displayPath(baseDir, target) {
    const rel = relative(baseDir, target);
    const value = rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : target;
    return value.replaceAll("\\", "/");
}
function unique(values) {
    return [...new Set(values)];
}
function isTruthy(value) {
    return value !== undefined && ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}
//# sourceMappingURL=config.js.map