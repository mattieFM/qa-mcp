import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { capturePage } from "./browser.js";
import { loadResolvedRouteConfig, normalizeTargetUrl } from "./config.js";
import { comparePngBuffers } from "./diff.js";
import type { FigmaBaselineSource, QaReviewInput, QaReviewOutput } from "./schemas.js";

export interface ReviewResult {
  text: string;
  image: Buffer;
  structured: QaReviewOutput;
}

export async function runQaReview(input: QaReviewInput): Promise<ReviewResult> {
  const target = normalizeTargetUrl(input.url);
  const config = loadResolvedRouteConfig(target);
  const baselineBuffer = readFileSync(config.baseline);
  assertBaselineIntegrity(baselineBuffer, config.baselineSource);
  const capture = await capturePage(target, input, config);
  const diff = comparePngBuffers(
    baselineBuffer,
    capture.png,
    {
      pixelThreshold: config.pixelThreshold,
      maxRegions: config.maxRegions,
    },
    capture.maskRects,
  );

  const status =
    diff.dimensionsMatch && diff.diffPercent <= config.maxDiffPercent ? "pass" : "fail";
  const instructions = buildInstructions(status);
  const structured: QaReviewOutput = {
    status,
    url: capture.finalUrl,
    baselineKey: config.baselineKey,
    baseline: config.baselineDisplayPath,
    ...(config.baselineSource !== undefined ? { baselineSource: config.baselineSource } : {}),
    screenshotSize: diff.screenshotSize,
    baselineSize: diff.baselineSize,
    comparedSize: diff.comparedSize,
    dimensionsMatch: diff.dimensionsMatch,
    changedPixels: diff.changedPixels,
    diffPercent: round(diff.diffPercent, 6),
    maxDiffPercent: config.maxDiffPercent,
    pixelThreshold: config.pixelThreshold,
    regions: diff.regions.map((region) => ({
      ...region,
      imagePercent: round(region.imagePercent, 6),
      densityPercent: round(region.densityPercent, 6),
    })),
    instructions,
  };

  return {
    text: formatTextReport(structured),
    image: diff.annotatedPng,
    structured,
  };
}

export function assertBaselineIntegrity(
  baselineBuffer: Buffer,
  source: FigmaBaselineSource | undefined,
): void {
  if (!source) return;
  const actualSha256 = createHash("sha256").update(baselineBuffer).digest("hex");
  if (actualSha256 !== source.sha256) {
    throw new Error(
      `Baseline integrity check failed: manifest expects Figma SHA-256 ${source.sha256}, but the stored PNG is ${actualSha256}. Fetch the approved node with Figma MCP again, then pass that PNG to QA_STORE_BASELINE.`,
    );
  }
}

function buildInstructions(status: "pass" | "fail"): string[] {
  if (status === "pass") {
    return [
      "The page is within the configured visual tolerance; no visual fix is required.",
      "Use the same QA_REVIEW input after later UI changes to preserve the comparison conditions.",
    ];
  }

  return [
    "Open the returned diff image: bright magenta/blue pixels are pixel changes; orange marks image-size-only differences; numbered boxes map to the ranked regions below.",
    "Fix Region 1 first, then continue in rank order. Coordinates are CSS pixels from the compared image's top-left corner.",
    "Use each region's pattern hint to choose what to inspect, but verify the actual DOM/CSS rather than guessing from the hint alone.",
    "Call QA_REVIEW again with the same URL and session inputs after each fix; finish only when status is PASS.",
  ];
}

function formatTextReport(result: QaReviewOutput): string {
  const lines = [
    `QA_REVIEW RESULT: ${result.status.toUpperCase()}`,
    `URL: ${result.url}`,
    `Baseline association: ${JSON.stringify(result.baselineKey)} -> ${result.baseline}`,
    result.baselineSource
      ? formatBaselineSource(result.baselineSource)
      : "Baseline source: legacy/manual (no Figma provenance recorded)",
    `Screenshot: ${formatSize(result.screenshotSize)} | Baseline: ${formatSize(result.baselineSize)} | Compared canvas: ${formatSize(result.comparedSize)}`,
    `Dimensions: ${result.dimensionsMatch ? "match" : "MISMATCH (automatic failure)"}`,
    `Changed pixels: ${result.changedPixels} (${result.diffPercent.toFixed(4)}%) | Allowed: ${result.maxDiffPercent.toFixed(4)}% | Per-pixel threshold: ${result.pixelThreshold.toFixed(3)}`,
    "",
    "ISSUES (ranked by changed-pixel count)",
  ];

  if (result.regions.length === 0) {
    lines.push("None.");
  } else {
    for (const region of result.regions) {
      lines.push(`${region.rank}. ${region.description}`);
    }
  }

  lines.push("", "AGENT INSTRUCTIONS");
  result.instructions.forEach((instruction, index) => {
    lines.push(`${index + 1}. ${instruction}`);
  });
  return lines.join("\n");
}

function formatBaselineSource(source: FigmaBaselineSource): string {
  const via = source.provider === "figma-mcp" ? "FIGMA MCP" : "FIGMA REST (legacy)";
  return `Baseline source: ${via} file=${source.fileKey}, node=${source.nodeId}, SHA-256 verified`;
}

function formatSize(size: { width: number; height: number }): string {
  return `${size.width}x${size.height}`;
}

function round(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}
