import { type BaselineManifest, type FigmaBaselineSource, type RouteConfig } from "./schemas.js";
export interface ResolvedRouteConfig {
    baseline: string;
    baselineDisplayPath: string;
    baselineKey: string;
    baselineSource?: FigmaBaselineSource;
    viewport: {
        width: number;
        height: number;
    };
    fullPage: boolean;
    waitUntil: "load" | "domcontentloaded" | "networkidle";
    waitForSelector?: string;
    timeoutMs: number;
    settleMs: number;
    pixelThreshold: number;
    maxDiffPercent: number;
    maxRegions: number;
    maskSelectors: string[];
    colorScheme: "light" | "dark" | "no-preference";
    reducedMotion: "reduce" | "no-preference";
    locale: string;
    timezoneId: string;
    userAgent?: string;
    ignoreHTTPSErrors: boolean;
}
export declare function normalizeTargetUrl(raw: string): URL;
export declare function assertAllowedHost(hostname: string): void;
export declare function getWorkspaceRoot(): string | undefined;
export declare function assertPathWithinWorkspace(targetPath: string, label: string): void;
export declare function getBaselineManifestPath(): string;
export declare function loadResolvedRouteConfig(url: URL): ResolvedRouteConfig;
export declare function readBaselineManifest(path?: string, options?: {
    allowMissing?: boolean;
}): BaselineManifest;
export declare function findManifestRoute(manifest: BaselineManifest, url: URL): {
    key: string;
    route: RouteConfig;
} | undefined;
export declare function routeCandidates(url: URL): string[];
export declare function portableRouteKey(url: URL): string;
export declare function resolveManifestPath(manifestDir: string, configuredPath: string): string;
export declare function displayPath(baseDir: string, target: string): string;
