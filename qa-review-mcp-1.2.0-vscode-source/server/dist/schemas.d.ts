import * as z from "zod/v4";
export declare const ViewportSchema: z.ZodObject<{
    width: z.ZodNumber;
    height: z.ZodNumber;
}, z.core.$strict>;
export declare const HttpCredentialsSchema: z.ZodObject<{
    username: z.ZodString;
    password: z.ZodString;
}, z.core.$strict>;
export declare const CookieSchema: z.ZodObject<{
    name: z.ZodString;
    value: z.ZodString;
    url: z.ZodOptional<z.ZodString>;
    domain: z.ZodOptional<z.ZodString>;
    path: z.ZodDefault<z.ZodString>;
    expires: z.ZodOptional<z.ZodNumber>;
    httpOnly: z.ZodDefault<z.ZodBoolean>;
    secure: z.ZodDefault<z.ZodBoolean>;
    sameSite: z.ZodDefault<z.ZodEnum<{
        Strict: "Strict";
        Lax: "Lax";
        None: "None";
    }>>;
}, z.core.$strict>;
/**
 * The agent-facing input intentionally contains only request/session state.
 * Visual QA policy (baseline, viewport, thresholds and masks) lives in the
 * baseline manifest so an agent cannot quietly weaken the review.
 */
export declare const QaReviewInputSchema: z.ZodObject<{
    url: z.ZodString;
    headers: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    localStorage: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    sessionStorage: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    cookies: z.ZodOptional<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        value: z.ZodString;
        url: z.ZodOptional<z.ZodString>;
        domain: z.ZodOptional<z.ZodString>;
        path: z.ZodDefault<z.ZodString>;
        expires: z.ZodOptional<z.ZodNumber>;
        httpOnly: z.ZodDefault<z.ZodBoolean>;
        secure: z.ZodDefault<z.ZodBoolean>;
        sameSite: z.ZodDefault<z.ZodEnum<{
            Strict: "Strict";
            Lax: "Lax";
            None: "None";
        }>>;
    }, z.core.$strict>>>;
    httpCredentials: z.ZodOptional<z.ZodObject<{
        username: z.ZodString;
        password: z.ZodString;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type QaReviewInput = z.infer<typeof QaReviewInputSchema>;
/** New provenance format: the image was handed to this server by an agent after a Figma MCP call. */
export declare const FigmaMcpBaselineSourceSchema: z.ZodObject<{
    provider: z.ZodLiteral<"figma-mcp">;
    figmaUrl: z.ZodString;
    fileKey: z.ZodString;
    nodeId: z.ZodString;
    version: z.ZodOptional<z.ZodString>;
    format: z.ZodLiteral<"png">;
    delivery: z.ZodEnum<{
        "inline-base64": "inline-base64";
        "temporary-url": "temporary-url";
    }>;
    assetHost: z.ZodOptional<z.ZodString>;
    storedAt: z.ZodString;
    sha256: z.ZodString;
    width: z.ZodNumber;
    height: z.ZodNumber;
}, z.core.$strict>;
/** Accepted only for manifests produced by the interrupted 1.1 preview. */
export declare const LegacyFigmaBaselineSourceSchema: z.ZodObject<{
    provider: z.ZodLiteral<"figma">;
    figmaUrl: z.ZodString;
    fileKey: z.ZodString;
    nodeId: z.ZodString;
    format: z.ZodLiteral<"png">;
    scale: z.ZodLiteral<1>;
    contentsOnly: z.ZodLiteral<true>;
    useAbsoluteBounds: z.ZodLiteral<false>;
    version: z.ZodOptional<z.ZodString>;
    fetchedAt: z.ZodString;
    sha256: z.ZodString;
    width: z.ZodNumber;
    height: z.ZodNumber;
}, z.core.$strict>;
export declare const FigmaBaselineSourceSchema: z.ZodUnion<readonly [z.ZodObject<{
    provider: z.ZodLiteral<"figma-mcp">;
    figmaUrl: z.ZodString;
    fileKey: z.ZodString;
    nodeId: z.ZodString;
    version: z.ZodOptional<z.ZodString>;
    format: z.ZodLiteral<"png">;
    delivery: z.ZodEnum<{
        "inline-base64": "inline-base64";
        "temporary-url": "temporary-url";
    }>;
    assetHost: z.ZodOptional<z.ZodString>;
    storedAt: z.ZodString;
    sha256: z.ZodString;
    width: z.ZodNumber;
    height: z.ZodNumber;
}, z.core.$strict>, z.ZodObject<{
    provider: z.ZodLiteral<"figma">;
    figmaUrl: z.ZodString;
    fileKey: z.ZodString;
    nodeId: z.ZodString;
    format: z.ZodLiteral<"png">;
    scale: z.ZodLiteral<1>;
    contentsOnly: z.ZodLiteral<true>;
    useAbsoluteBounds: z.ZodLiteral<false>;
    version: z.ZodOptional<z.ZodString>;
    fetchedAt: z.ZodString;
    sha256: z.ZodString;
    width: z.ZodNumber;
    height: z.ZodNumber;
}, z.core.$strict>]>;
export type FigmaMcpBaselineSource = z.infer<typeof FigmaMcpBaselineSourceSchema>;
export type FigmaBaselineSource = z.infer<typeof FigmaBaselineSourceSchema>;
export declare const RouteConfigSchema: z.ZodObject<{
    baseline: z.ZodString;
    baselineSource: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
        provider: z.ZodLiteral<"figma-mcp">;
        figmaUrl: z.ZodString;
        fileKey: z.ZodString;
        nodeId: z.ZodString;
        version: z.ZodOptional<z.ZodString>;
        format: z.ZodLiteral<"png">;
        delivery: z.ZodEnum<{
            "inline-base64": "inline-base64";
            "temporary-url": "temporary-url";
        }>;
        assetHost: z.ZodOptional<z.ZodString>;
        storedAt: z.ZodString;
        sha256: z.ZodString;
        width: z.ZodNumber;
        height: z.ZodNumber;
    }, z.core.$strict>, z.ZodObject<{
        provider: z.ZodLiteral<"figma">;
        figmaUrl: z.ZodString;
        fileKey: z.ZodString;
        nodeId: z.ZodString;
        format: z.ZodLiteral<"png">;
        scale: z.ZodLiteral<1>;
        contentsOnly: z.ZodLiteral<true>;
        useAbsoluteBounds: z.ZodLiteral<false>;
        version: z.ZodOptional<z.ZodString>;
        fetchedAt: z.ZodString;
        sha256: z.ZodString;
        width: z.ZodNumber;
        height: z.ZodNumber;
    }, z.core.$strict>]>>;
    viewport: z.ZodOptional<z.ZodObject<{
        width: z.ZodNumber;
        height: z.ZodNumber;
    }, z.core.$strict>>;
    fullPage: z.ZodOptional<z.ZodBoolean>;
    waitUntil: z.ZodOptional<z.ZodEnum<{
        load: "load";
        domcontentloaded: "domcontentloaded";
        networkidle: "networkidle";
    }>>;
    waitForSelector: z.ZodOptional<z.ZodString>;
    timeoutMs: z.ZodOptional<z.ZodNumber>;
    settleMs: z.ZodOptional<z.ZodNumber>;
    pixelThreshold: z.ZodOptional<z.ZodNumber>;
    maxDiffPercent: z.ZodOptional<z.ZodNumber>;
    maxRegions: z.ZodOptional<z.ZodNumber>;
    maskSelectors: z.ZodOptional<z.ZodArray<z.ZodString>>;
    colorScheme: z.ZodOptional<z.ZodEnum<{
        light: "light";
        dark: "dark";
        "no-preference": "no-preference";
    }>>;
    reducedMotion: z.ZodOptional<z.ZodEnum<{
        "no-preference": "no-preference";
        reduce: "reduce";
    }>>;
    locale: z.ZodOptional<z.ZodString>;
    timezoneId: z.ZodOptional<z.ZodString>;
    userAgent: z.ZodOptional<z.ZodString>;
    ignoreHTTPSErrors: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>;
export declare const ManifestDefaultsSchema: z.ZodObject<{
    viewport: z.ZodOptional<z.ZodObject<{
        width: z.ZodNumber;
        height: z.ZodNumber;
    }, z.core.$strict>>;
    fullPage: z.ZodOptional<z.ZodBoolean>;
    waitUntil: z.ZodOptional<z.ZodEnum<{
        load: "load";
        domcontentloaded: "domcontentloaded";
        networkidle: "networkidle";
    }>>;
    waitForSelector: z.ZodOptional<z.ZodString>;
    timeoutMs: z.ZodOptional<z.ZodNumber>;
    settleMs: z.ZodOptional<z.ZodNumber>;
    pixelThreshold: z.ZodOptional<z.ZodNumber>;
    maxDiffPercent: z.ZodOptional<z.ZodNumber>;
    maxRegions: z.ZodOptional<z.ZodNumber>;
    maskSelectors: z.ZodOptional<z.ZodArray<z.ZodString>>;
    colorScheme: z.ZodOptional<z.ZodEnum<{
        light: "light";
        dark: "dark";
        "no-preference": "no-preference";
    }>>;
    reducedMotion: z.ZodOptional<z.ZodEnum<{
        "no-preference": "no-preference";
        reduce: "reduce";
    }>>;
    locale: z.ZodOptional<z.ZodString>;
    timezoneId: z.ZodOptional<z.ZodString>;
    userAgent: z.ZodOptional<z.ZodString>;
    ignoreHTTPSErrors: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>;
export declare const BaselineManifestSchema: z.ZodObject<{
    $schema: z.ZodOptional<z.ZodString>;
    defaults: z.ZodOptional<z.ZodObject<{
        viewport: z.ZodOptional<z.ZodObject<{
            width: z.ZodNumber;
            height: z.ZodNumber;
        }, z.core.$strict>>;
        fullPage: z.ZodOptional<z.ZodBoolean>;
        waitUntil: z.ZodOptional<z.ZodEnum<{
            load: "load";
            domcontentloaded: "domcontentloaded";
            networkidle: "networkidle";
        }>>;
        waitForSelector: z.ZodOptional<z.ZodString>;
        timeoutMs: z.ZodOptional<z.ZodNumber>;
        settleMs: z.ZodOptional<z.ZodNumber>;
        pixelThreshold: z.ZodOptional<z.ZodNumber>;
        maxDiffPercent: z.ZodOptional<z.ZodNumber>;
        maxRegions: z.ZodOptional<z.ZodNumber>;
        maskSelectors: z.ZodOptional<z.ZodArray<z.ZodString>>;
        colorScheme: z.ZodOptional<z.ZodEnum<{
            light: "light";
            dark: "dark";
            "no-preference": "no-preference";
        }>>;
        reducedMotion: z.ZodOptional<z.ZodEnum<{
            "no-preference": "no-preference";
            reduce: "reduce";
        }>>;
        locale: z.ZodOptional<z.ZodString>;
        timezoneId: z.ZodOptional<z.ZodString>;
        userAgent: z.ZodOptional<z.ZodString>;
        ignoreHTTPSErrors: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>>;
    routes: z.ZodRecord<z.ZodString, z.ZodObject<{
        baseline: z.ZodString;
        baselineSource: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
            provider: z.ZodLiteral<"figma-mcp">;
            figmaUrl: z.ZodString;
            fileKey: z.ZodString;
            nodeId: z.ZodString;
            version: z.ZodOptional<z.ZodString>;
            format: z.ZodLiteral<"png">;
            delivery: z.ZodEnum<{
                "inline-base64": "inline-base64";
                "temporary-url": "temporary-url";
            }>;
            assetHost: z.ZodOptional<z.ZodString>;
            storedAt: z.ZodString;
            sha256: z.ZodString;
            width: z.ZodNumber;
            height: z.ZodNumber;
        }, z.core.$strict>, z.ZodObject<{
            provider: z.ZodLiteral<"figma">;
            figmaUrl: z.ZodString;
            fileKey: z.ZodString;
            nodeId: z.ZodString;
            format: z.ZodLiteral<"png">;
            scale: z.ZodLiteral<1>;
            contentsOnly: z.ZodLiteral<true>;
            useAbsoluteBounds: z.ZodLiteral<false>;
            version: z.ZodOptional<z.ZodString>;
            fetchedAt: z.ZodString;
            sha256: z.ZodString;
            width: z.ZodNumber;
            height: z.ZodNumber;
        }, z.core.$strict>]>>;
        viewport: z.ZodOptional<z.ZodObject<{
            width: z.ZodNumber;
            height: z.ZodNumber;
        }, z.core.$strict>>;
        fullPage: z.ZodOptional<z.ZodBoolean>;
        waitUntil: z.ZodOptional<z.ZodEnum<{
            load: "load";
            domcontentloaded: "domcontentloaded";
            networkidle: "networkidle";
        }>>;
        waitForSelector: z.ZodOptional<z.ZodString>;
        timeoutMs: z.ZodOptional<z.ZodNumber>;
        settleMs: z.ZodOptional<z.ZodNumber>;
        pixelThreshold: z.ZodOptional<z.ZodNumber>;
        maxDiffPercent: z.ZodOptional<z.ZodNumber>;
        maxRegions: z.ZodOptional<z.ZodNumber>;
        maskSelectors: z.ZodOptional<z.ZodArray<z.ZodString>>;
        colorScheme: z.ZodOptional<z.ZodEnum<{
            light: "light";
            dark: "dark";
            "no-preference": "no-preference";
        }>>;
        reducedMotion: z.ZodOptional<z.ZodEnum<{
            "no-preference": "no-preference";
            reduce: "reduce";
        }>>;
        locale: z.ZodOptional<z.ZodString>;
        timezoneId: z.ZodOptional<z.ZodString>;
        userAgent: z.ZodOptional<z.ZodString>;
        ignoreHTTPSErrors: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type RouteConfig = z.infer<typeof RouteConfigSchema>;
export type BaselineManifest = z.infer<typeof BaselineManifestSchema>;
export declare const QaRegionOutputSchema: z.ZodObject<{
    rank: z.ZodNumber;
    severity: z.ZodEnum<{
        major: "major";
        moderate: "moderate";
        minor: "minor";
    }>;
    location: z.ZodString;
    x: z.ZodNumber;
    y: z.ZodNumber;
    width: z.ZodNumber;
    height: z.ZodNumber;
    changedPixels: z.ZodNumber;
    imagePercent: z.ZodNumber;
    densityPercent: z.ZodNumber;
    pattern: z.ZodString;
    brightness: z.ZodString;
    description: z.ZodString;
}, z.core.$strict>;
export declare const QaReviewOutputSchema: z.ZodObject<{
    status: z.ZodEnum<{
        pass: "pass";
        fail: "fail";
    }>;
    url: z.ZodString;
    baselineKey: z.ZodString;
    baseline: z.ZodString;
    baselineSource: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
        provider: z.ZodLiteral<"figma-mcp">;
        figmaUrl: z.ZodString;
        fileKey: z.ZodString;
        nodeId: z.ZodString;
        version: z.ZodOptional<z.ZodString>;
        format: z.ZodLiteral<"png">;
        delivery: z.ZodEnum<{
            "inline-base64": "inline-base64";
            "temporary-url": "temporary-url";
        }>;
        assetHost: z.ZodOptional<z.ZodString>;
        storedAt: z.ZodString;
        sha256: z.ZodString;
        width: z.ZodNumber;
        height: z.ZodNumber;
    }, z.core.$strict>, z.ZodObject<{
        provider: z.ZodLiteral<"figma">;
        figmaUrl: z.ZodString;
        fileKey: z.ZodString;
        nodeId: z.ZodString;
        format: z.ZodLiteral<"png">;
        scale: z.ZodLiteral<1>;
        contentsOnly: z.ZodLiteral<true>;
        useAbsoluteBounds: z.ZodLiteral<false>;
        version: z.ZodOptional<z.ZodString>;
        fetchedAt: z.ZodString;
        sha256: z.ZodString;
        width: z.ZodNumber;
        height: z.ZodNumber;
    }, z.core.$strict>]>>;
    screenshotSize: z.ZodObject<{
        width: z.ZodNumber;
        height: z.ZodNumber;
    }, z.core.$strip>;
    baselineSize: z.ZodObject<{
        width: z.ZodNumber;
        height: z.ZodNumber;
    }, z.core.$strip>;
    comparedSize: z.ZodObject<{
        width: z.ZodNumber;
        height: z.ZodNumber;
    }, z.core.$strip>;
    dimensionsMatch: z.ZodBoolean;
    changedPixels: z.ZodNumber;
    diffPercent: z.ZodNumber;
    maxDiffPercent: z.ZodNumber;
    pixelThreshold: z.ZodNumber;
    regions: z.ZodArray<z.ZodObject<{
        rank: z.ZodNumber;
        severity: z.ZodEnum<{
            major: "major";
            moderate: "moderate";
            minor: "minor";
        }>;
        location: z.ZodString;
        x: z.ZodNumber;
        y: z.ZodNumber;
        width: z.ZodNumber;
        height: z.ZodNumber;
        changedPixels: z.ZodNumber;
        imagePercent: z.ZodNumber;
        densityPercent: z.ZodNumber;
        pattern: z.ZodString;
        brightness: z.ZodString;
        description: z.ZodString;
    }, z.core.$strict>>;
    instructions: z.ZodArray<z.ZodString>;
}, z.core.$strict>;
export type QaReviewOutput = z.infer<typeof QaReviewOutputSchema>;
/**
 * This writer consumes the output of an already-attached Figma MCP server.
 * It intentionally has no Figma credentials and no browser-screenshot input.
 */
export declare const QaStoreBaselineInputSchema: z.ZodObject<{
    url: z.ZodString;
    figmaUrl: z.ZodString;
    nodeId: z.ZodOptional<z.ZodString>;
    version: z.ZodOptional<z.ZodString>;
    pngBase64: z.ZodOptional<z.ZodString>;
    pngUrl: z.ZodOptional<z.ZodString>;
    overwrite: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strict>;
export type QaStoreBaselineInput = z.infer<typeof QaStoreBaselineInputSchema>;
export declare const QaStoreBaselineOutputSchema: z.ZodObject<{
    status: z.ZodLiteral<"stored">;
    url: z.ZodString;
    routeKey: z.ZodString;
    manifest: z.ZodString;
    baseline: z.ZodString;
    routeCreated: z.ZodBoolean;
    baselineChanged: z.ZodBoolean;
    bytes: z.ZodNumber;
    source: z.ZodObject<{
        provider: z.ZodLiteral<"figma-mcp">;
        figmaUrl: z.ZodString;
        fileKey: z.ZodString;
        nodeId: z.ZodString;
        version: z.ZodOptional<z.ZodString>;
        format: z.ZodLiteral<"png">;
        delivery: z.ZodEnum<{
            "inline-base64": "inline-base64";
            "temporary-url": "temporary-url";
        }>;
        assetHost: z.ZodOptional<z.ZodString>;
        storedAt: z.ZodString;
        sha256: z.ZodString;
        width: z.ZodNumber;
        height: z.ZodNumber;
    }, z.core.$strict>;
    instructions: z.ZodArray<z.ZodString>;
}, z.core.$strict>;
export type QaStoreBaselineOutput = z.infer<typeof QaStoreBaselineOutputSchema>;
