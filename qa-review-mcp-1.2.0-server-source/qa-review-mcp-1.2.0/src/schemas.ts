import * as z from "zod/v4";

export const ViewportSchema = z
  .object({
    width: z.number().int().min(1).max(16_384),
    height: z.number().int().min(1).max(16_384),
  })
  .strict();

export const HttpCredentialsSchema = z
  .object({
    username: z.string(),
    password: z.string(),
  })
  .strict();

export const CookieSchema = z
  .object({
    name: z.string().min(1),
    value: z.string(),
    url: z.string().url().optional(),
    domain: z.string().min(1).optional(),
    path: z.string().default("/"),
    expires: z.number().optional(),
    httpOnly: z.boolean().default(false),
    secure: z.boolean().default(false),
    sameSite: z.enum(["Strict", "Lax", "None"]).default("Lax"),
  })
  .strict()
  .refine((cookie) => Boolean(cookie.url || cookie.domain), {
    message: "Each cookie must include either url or domain.",
  });

/**
 * The agent-facing input intentionally contains only request/session state.
 * Visual QA policy (baseline, viewport, thresholds and masks) lives in the
 * baseline manifest so an agent cannot quietly weaken the review.
 */
export const QaReviewInputSchema = z
  .object({
    url: z
      .string()
      .min(1)
      .describe(
        "Browser URL or path, for example http://localhost:8080/ui or localhost:8080/ui.",
      ),
    headers: z
      .record(z.string(), z.string())
      .optional()
      .describe("Optional HTTP headers, including Authorization."),
    localStorage: z
      .record(z.string(), z.string())
      .optional()
      .describe("Optional localStorage values applied to the target origin before navigation."),
    sessionStorage: z
      .record(z.string(), z.string())
      .optional()
      .describe("Optional sessionStorage values applied before application scripts run."),
    cookies: z
      .array(CookieSchema)
      .max(100)
      .optional()
      .describe("Optional browser cookies."),
    httpCredentials: HttpCredentialsSchema.optional().describe(
      "Optional HTTP Basic authentication credentials.",
    ),
  })
  .strict();

export type QaReviewInput = z.infer<typeof QaReviewInputSchema>;

/** New provenance format: the image was handed to this server by an agent after a Figma MCP call. */
export const FigmaMcpBaselineSourceSchema = z
  .object({
    provider: z.literal("figma-mcp"),
    figmaUrl: z.string().url(),
    fileKey: z.string().min(1),
    nodeId: z.string().min(1),
    version: z.string().min(1).optional(),
    format: z.literal("png"),
    delivery: z.enum(["inline-base64", "temporary-url"]),
    assetHost: z.string().min(1).optional(),
    storedAt: z.string().datetime({ offset: true }),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .strict();

/** Accepted only for manifests produced by the interrupted 1.1 preview. */
export const LegacyFigmaBaselineSourceSchema = z
  .object({
    provider: z.literal("figma"),
    figmaUrl: z.string().url(),
    fileKey: z.string().min(1),
    nodeId: z.string().min(1),
    format: z.literal("png"),
    scale: z.literal(1),
    contentsOnly: z.literal(true),
    useAbsoluteBounds: z.literal(false),
    version: z.string().min(1).optional(),
    fetchedAt: z.string().datetime({ offset: true }),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .strict();

export const FigmaBaselineSourceSchema = z.union([
  FigmaMcpBaselineSourceSchema,
  LegacyFigmaBaselineSourceSchema,
]);

export type FigmaMcpBaselineSource = z.infer<typeof FigmaMcpBaselineSourceSchema>;
export type FigmaBaselineSource = z.infer<typeof FigmaBaselineSourceSchema>;

export const RouteConfigSchema = z
  .object({
    baseline: z.string().min(1),
    baselineSource: FigmaBaselineSourceSchema.optional(),
    viewport: ViewportSchema.optional(),
    fullPage: z.boolean().optional(),
    waitUntil: z.enum(["load", "domcontentloaded", "networkidle"]).optional(),
    waitForSelector: z.string().min(1).optional(),
    timeoutMs: z.number().int().min(100).max(120_000).optional(),
    settleMs: z.number().int().min(0).max(30_000).optional(),
    pixelThreshold: z.number().min(0).max(1).optional(),
    maxDiffPercent: z.number().min(0).max(100).optional(),
    maxRegions: z.number().int().min(1).max(20).optional(),
    maskSelectors: z.array(z.string().min(1)).max(100).optional(),
    colorScheme: z.enum(["light", "dark", "no-preference"]).optional(),
    reducedMotion: z.enum(["reduce", "no-preference"]).optional(),
    locale: z.string().min(2).optional(),
    timezoneId: z.string().min(1).optional(),
    userAgent: z.string().min(1).optional(),
    ignoreHTTPSErrors: z.boolean().optional(),
  })
  .strict();

export const ManifestDefaultsSchema = RouteConfigSchema.omit({
  baseline: true,
  baselineSource: true,
}).strict();

export const BaselineManifestSchema = z
  .object({
    $schema: z.string().min(1).optional(),
    defaults: ManifestDefaultsSchema.optional(),
    routes: z.record(z.string(), RouteConfigSchema),
  })
  .strict();

export type RouteConfig = z.infer<typeof RouteConfigSchema>;
export type BaselineManifest = z.infer<typeof BaselineManifestSchema>;

export const QaRegionOutputSchema = z
  .object({
    rank: z.number().int(),
    severity: z.enum(["major", "moderate", "minor"]),
    location: z.string(),
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int(),
    height: z.number().int(),
    changedPixels: z.number().int(),
    imagePercent: z.number(),
    densityPercent: z.number(),
    pattern: z.string(),
    brightness: z.string(),
    description: z.string(),
  })
  .strict();

export const QaReviewOutputSchema = z
  .object({
    status: z.enum(["pass", "fail"]),
    url: z.string(),
    baselineKey: z.string(),
    baseline: z.string(),
    baselineSource: FigmaBaselineSourceSchema.optional(),
    screenshotSize: z.object({ width: z.number().int(), height: z.number().int() }),
    baselineSize: z.object({ width: z.number().int(), height: z.number().int() }),
    comparedSize: z.object({ width: z.number().int(), height: z.number().int() }),
    dimensionsMatch: z.boolean(),
    changedPixels: z.number().int(),
    diffPercent: z.number(),
    maxDiffPercent: z.number(),
    pixelThreshold: z.number(),
    regions: z.array(QaRegionOutputSchema),
    instructions: z.array(z.string()),
  })
  .strict();

export type QaReviewOutput = z.infer<typeof QaReviewOutputSchema>;

/**
 * This writer consumes the output of an already-attached Figma MCP server.
 * It intentionally has no Figma credentials and no browser-screenshot input.
 */
export const QaStoreBaselineInputSchema = z
  .object({
    url: z
      .string()
      .min(1)
      .describe(
        "Browser URL or path to associate with the baseline, using the same form as QA_REVIEW.",
      ),
    figmaUrl: z
      .string()
      .url()
      .describe(
        "Approved Figma selection link used for the immediately preceding Figma MCP get_screenshot or download_assets call.",
      ),
    nodeId: z
      .string()
      .min(1)
      .max(256)
      .optional()
      .describe("Optional Figma node ID when figmaUrl does not include node-id."),
    version: z
      .string()
      .min(1)
      .max(256)
      .optional()
      .describe("Optional Figma version ID when a pinned file version was fetched."),
    pngBase64: z
      .string()
      .min(1)
      .optional()
      .describe(
        "The PNG returned by Figma MCP get_screenshot, as raw base64 or a data:image/png;base64 URI. Do not pass a browser screenshot.",
      ),
    pngUrl: z
      .string()
      .url()
      .optional()
      .describe(
        "A temporary HTTPS PNG URL returned by Figma MCP get_screenshot or download_assets.",
      ),
    overwrite: z
      .boolean()
      .default(false)
      .describe(
        "Must be true when deliberately replacing an existing route with a different approved Figma render.",
      ),
  })
  .strict()
  .superRefine((value, context) => {
    const count = Number(value.pngBase64 !== undefined) + Number(value.pngUrl !== undefined);
    if (count !== 1) {
      context.addIssue({
        code: "custom",
        message: "Provide exactly one of pngBase64 or pngUrl from the preceding Figma MCP call.",
        path: ["pngBase64"],
      });
    }
  });

export type QaStoreBaselineInput = z.infer<typeof QaStoreBaselineInputSchema>;

export const QaStoreBaselineOutputSchema = z
  .object({
    status: z.literal("stored"),
    url: z.string(),
    routeKey: z.string(),
    manifest: z.string(),
    baseline: z.string(),
    routeCreated: z.boolean(),
    baselineChanged: z.boolean(),
    bytes: z.number().int().positive(),
    source: FigmaMcpBaselineSourceSchema,
    instructions: z.array(z.string()),
  })
  .strict();

export type QaStoreBaselineOutput = z.infer<typeof QaStoreBaselineOutputSchema>;
