import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import type { MaskRect } from "./browser.js";

export interface DiffOptions {
  pixelThreshold: number;
  maxRegions: number;
}

export interface DiffRegion {
  rank: number;
  severity: "major" | "moderate" | "minor";
  location: string;
  x: number;
  y: number;
  width: number;
  height: number;
  changedPixels: number;
  imagePercent: number;
  densityPercent: number;
  pattern: string;
  brightness: string;
  description: string;
}

export interface DiffResult {
  annotatedPng: Buffer;
  screenshotSize: { width: number; height: number };
  baselineSize: { width: number; height: number };
  comparedSize: { width: number; height: number };
  dimensionsMatch: boolean;
  changedPixels: number;
  diffPercent: number;
  regions: DiffRegion[];
}

interface ComponentStats {
  changedPixels: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  brightnessDeltaSum: number;
}

const MASK_COLOR: [number, number, number, number] = [127, 127, 127, 255];
const SIZE_MISMATCH_COLOR: [number, number, number, number] = [255, 140, 0, 255];

export function comparePngBuffers(
  baselineBuffer: Buffer,
  screenshotBuffer: Buffer,
  options: DiffOptions,
  maskRects: MaskRect[] = [],
): DiffResult {
  const baselineSource = readPng(baselineBuffer, "baseline");
  const screenshotSource = readPng(screenshotBuffer, "screenshot");
  const width = Math.max(baselineSource.width, screenshotSource.width);
  const height = Math.max(baselineSource.height, screenshotSource.height);
  assertPixelBudget(width, height);

  const baseline = placeOnCanvas(baselineSource, width, height);
  const screenshot = placeOnCanvas(screenshotSource, width, height);
  applyMasks(baseline, maskRects);
  applyMasks(screenshot, maskRects);

  const pixelDiff = new PNG({ width, height });
  pixelmatch(baseline.data, screenshot.data, pixelDiff.data, width, height, {
    threshold: options.pixelThreshold,
    includeAA: false,
    diffMask: true,
    diffColor: [255, 0, 96],
    diffColorAlt: [0, 120, 255],
  });

  const rawMask = new Uint8Array(width * height);
  for (let pixel = 0; pixel < rawMask.length; pixel += 1) {
    if ((pixelDiff.data[pixel * 4 + 3] ?? 0) > 0) rawMask[pixel] = 1;
  }

  forceDimensionDifferences(
    rawMask,
    pixelDiff,
    baselineSource.width,
    baselineSource.height,
    screenshotSource.width,
    screenshotSource.height,
  );

  const changedPixels = countMask(rawMask);
  const totalPixels = width * height;
  const regions = findRegions(
    rawMask,
    width,
    height,
    baseline,
    screenshot,
    options.maxRegions,
  );
  const annotated = renderAnnotatedDiff(screenshot, pixelDiff, rawMask, regions);

  return {
    annotatedPng: PNG.sync.write(annotated),
    screenshotSize: { width: screenshotSource.width, height: screenshotSource.height },
    baselineSize: { width: baselineSource.width, height: baselineSource.height },
    comparedSize: { width, height },
    dimensionsMatch:
      baselineSource.width === screenshotSource.width &&
      baselineSource.height === screenshotSource.height,
    changedPixels,
    diffPercent: totalPixels === 0 ? 0 : (changedPixels / totalPixels) * 100,
    regions,
  };
}

function readPng(buffer: Buffer, label: string): PNG {
  let png: PNG;
  try {
    png = PNG.sync.read(buffer);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not decode ${label} PNG: ${message}`);
  }
  assertPixelBudget(png.width, png.height);
  return png;
}

function assertPixelBudget(width: number, height: number): void {
  const configured = Number(process.env.QA_MAX_PIXELS ?? "25000000");
  const maxPixels = Number.isFinite(configured) && configured > 0 ? configured : 25_000_000;
  const pixels = width * height;
  if (pixels > maxPixels) {
    throw new Error(
      `Image is ${width}x${height} (${pixels} pixels), exceeding QA_MAX_PIXELS=${maxPixels}.`,
    );
  }
}

function placeOnCanvas(source: PNG, width: number, height: number): PNG {
  const canvas = new PNG({ width, height });
  fill(canvas, 255, 255, 255, 255);
  PNG.bitblt(source, canvas, 0, 0, source.width, source.height, 0, 0);
  return canvas;
}

function fill(png: PNG, r: number, g: number, b: number, a: number): void {
  for (let index = 0; index < png.data.length; index += 4) {
    png.data[index] = r;
    png.data[index + 1] = g;
    png.data[index + 2] = b;
    png.data[index + 3] = a;
  }
}

function applyMasks(png: PNG, rects: MaskRect[]): void {
  for (const rect of rects) {
    const startX = clamp(Math.floor(rect.x), 0, png.width);
    const startY = clamp(Math.floor(rect.y), 0, png.height);
    const endX = clamp(Math.ceil(rect.x + rect.width), 0, png.width);
    const endY = clamp(Math.ceil(rect.y + rect.height), 0, png.height);

    for (let y = startY; y < endY; y += 1) {
      for (let x = startX; x < endX; x += 1) {
        setPixel(png, x, y, MASK_COLOR);
      }
    }
  }
}

function forceDimensionDifferences(
  rawMask: Uint8Array,
  pixelDiff: PNG,
  baselineWidth: number,
  baselineHeight: number,
  screenshotWidth: number,
  screenshotHeight: number,
): void {
  for (let y = 0; y < pixelDiff.height; y += 1) {
    for (let x = 0; x < pixelDiff.width; x += 1) {
      const insideBaseline = x < baselineWidth && y < baselineHeight;
      const insideScreenshot = x < screenshotWidth && y < screenshotHeight;
      if (insideBaseline === insideScreenshot) continue;

      const pixel = y * pixelDiff.width + x;
      rawMask[pixel] = 1;
      setPixel(pixelDiff, x, y, SIZE_MISMATCH_COLOR);
    }
  }
}

function countMask(mask: Uint8Array): number {
  let count = 0;
  for (const value of mask) count += value;
  return count;
}

function findRegions(
  rawMask: Uint8Array,
  width: number,
  height: number,
  baseline: PNG,
  screenshot: PNG,
  maxRegions: number,
): DiffRegion[] {
  if (countMask(rawMask) === 0) return [];

  const cellSize = clamp(Math.round(Math.min(width, height) / 120), 4, 12);
  const columns = Math.ceil(width / cellSize);
  const rows = Math.ceil(height / cellSize);
  const occupied = new Uint8Array(columns * rows);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!rawMask[y * width + x]) continue;
      occupied[Math.floor(y / cellSize) * columns + Math.floor(x / cellSize)] = 1;
    }
  }

  const dilated = dilateCells(occupied, columns, rows);
  const labels = labelComponents(dilated, columns, rows);
  const stats = new Map<number, ComponentStats>();

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      if (!rawMask[pixel]) continue;

      const cell = Math.floor(y / cellSize) * columns + Math.floor(x / cellSize);
      const component = labels[cell] ?? -1;
      if (component < 0) continue;

      const current = stats.get(component) ?? {
        changedPixels: 0,
        minX: x,
        minY: y,
        maxX: x,
        maxY: y,
        brightnessDeltaSum: 0,
      };
      current.changedPixels += 1;
      current.minX = Math.min(current.minX, x);
      current.minY = Math.min(current.minY, y);
      current.maxX = Math.max(current.maxX, x);
      current.maxY = Math.max(current.maxY, y);
      current.brightnessDeltaSum +=
        luminanceAt(screenshot, x, y) - luminanceAt(baseline, x, y);
      stats.set(component, current);
    }
  }

  const totalPixels = width * height;
  return [...stats.values()]
    .filter((component) => component.changedPixels >= 1)
    .sort(
      (a, b) =>
        b.changedPixels - a.changedPixels ||
        a.minY - b.minY ||
        a.minX - b.minX,
    )
    .slice(0, maxRegions)
    .map((component, index) => {
      const regionWidth = component.maxX - component.minX + 1;
      const regionHeight = component.maxY - component.minY + 1;
      const area = regionWidth * regionHeight;
      const imagePercent = (component.changedPixels / totalPixels) * 100;
      const areaPercent = (area / totalPixels) * 100;
      const densityPercent = (component.changedPixels / area) * 100;
      const severity = classifySeverity(imagePercent, areaPercent);
      const location = describeLocation(
        component.minX + regionWidth / 2,
        component.minY + regionHeight / 2,
        width,
        height,
      );
      const pattern = classifyPattern(
        regionWidth,
        regionHeight,
        densityPercent,
        areaPercent,
        width,
        height,
      );
      const brightness = describeBrightness(
        component.brightnessDeltaSum / component.changedPixels,
      );
      const rank = index + 1;
      const description = `${severity.toUpperCase()} ${location} region at x=${component.minX}, y=${component.minY}, w=${regionWidth}, h=${regionHeight}: ${component.changedPixels} changed pixels (${formatPercent(imagePercent)} of image; ${formatPercent(densityPercent)} density). ${pattern} ${brightness}`;

      return {
        rank,
        severity,
        location,
        x: component.minX,
        y: component.minY,
        width: regionWidth,
        height: regionHeight,
        changedPixels: component.changedPixels,
        imagePercent,
        densityPercent,
        pattern,
        brightness,
        description,
      };
    });
}

function dilateCells(source: Uint8Array, columns: number, rows: number): Uint8Array {
  const output = new Uint8Array(source.length);
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      if (!source[y * columns + x]) continue;
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          const nextX = x + offsetX;
          const nextY = y + offsetY;
          if (nextX < 0 || nextY < 0 || nextX >= columns || nextY >= rows) continue;
          output[nextY * columns + nextX] = 1;
        }
      }
    }
  }
  return output;
}

function labelComponents(source: Uint8Array, columns: number, rows: number): Int32Array {
  const labels = new Int32Array(source.length);
  labels.fill(-1);
  let nextLabel = 0;

  for (let start = 0; start < source.length; start += 1) {
    if (!source[start] || labels[start] !== -1) continue;

    const queue: number[] = [start];
    labels[start] = nextLabel;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const cell = queue[cursor];
      if (cell === undefined) continue;
      const x = cell % columns;
      const y = Math.floor(cell / columns);

      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          if (offsetX === 0 && offsetY === 0) continue;
          const nextX = x + offsetX;
          const nextY = y + offsetY;
          if (nextX < 0 || nextY < 0 || nextX >= columns || nextY >= rows) continue;
          const next = nextY * columns + nextX;
          if (!source[next] || labels[next] !== -1) continue;
          labels[next] = nextLabel;
          queue.push(next);
        }
      }
    }
    nextLabel += 1;
  }

  return labels;
}

function classifySeverity(
  changedImagePercent: number,
  boundingAreaPercent: number,
): "major" | "moderate" | "minor" {
  if (changedImagePercent >= 2 || boundingAreaPercent >= 25) return "major";
  if (changedImagePercent >= 0.2 || boundingAreaPercent >= 5) return "moderate";
  return "minor";
}

function classifyPattern(
  width: number,
  height: number,
  densityPercent: number,
  areaPercent: number,
  imageWidth: number,
  imageHeight: number,
): string {
  const aspect = width / Math.max(height, 1);
  if (areaPercent >= 30 && densityPercent < 30) {
    return "Widespread sparse change; check viewport, global layout, fonts, or a large positional shift.";
  }
  if (aspect >= 5 && height <= Math.max(24, imageHeight * 0.08)) {
    return "Thin horizontal change; check vertical position, element height, divider, or border alignment.";
  }
  if (aspect <= 0.2 && width <= Math.max(24, imageWidth * 0.08)) {
    return "Thin vertical change; check horizontal position, element width, divider, or border alignment.";
  }
  if (densityPercent >= 60) {
    return "Dense block change; check fill/color, visibility, replaced content, or a large component state.";
  }
  if (densityPercent <= 15) {
    return "Sparse edge/glyph change; check text, font metrics, borders, icons, or small alignment offsets.";
  }
  return "Mixed visual change; check layout, size, spacing, content, and component styling.";
}

function describeBrightness(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded >= 12) return `The screenshot is lighter here by about ${rounded} luminance units.`;
  if (rounded <= -12)
    return `The screenshot is darker here by about ${Math.abs(rounded)} luminance units.`;
  return "Average brightness is similar; prioritize geometry, color hue, text, or edge differences.";
}

function describeLocation(
  centerX: number,
  centerY: number,
  width: number,
  height: number,
): string {
  const horizontal = centerX < width / 3 ? "left" : centerX > (2 * width) / 3 ? "right" : "center";
  const vertical = centerY < height / 3 ? "top" : centerY > (2 * height) / 3 ? "bottom" : "middle";
  return horizontal === "center" && vertical === "middle" ? "center" : `${vertical}-${horizontal}`;
}

function luminanceAt(png: PNG, x: number, y: number): number {
  const index = (y * png.width + x) * 4;
  const r = png.data[index] ?? 0;
  const g = png.data[index + 1] ?? 0;
  const b = png.data[index + 2] ?? 0;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function renderAnnotatedDiff(
  screenshot: PNG,
  pixelDiff: PNG,
  rawMask: Uint8Array,
  regions: DiffRegion[],
): PNG {
  const output = new PNG({ width: screenshot.width, height: screenshot.height });

  for (let pixel = 0; pixel < rawMask.length; pixel += 1) {
    const index = pixel * 4;
    const actualR = screenshot.data[index] ?? 255;
    const actualG = screenshot.data[index + 1] ?? 255;
    const actualB = screenshot.data[index + 2] ?? 255;

    output.data[index] = Math.round(actualR * 0.55 + 255 * 0.45);
    output.data[index + 1] = Math.round(actualG * 0.55 + 255 * 0.45);
    output.data[index + 2] = Math.round(actualB * 0.55 + 255 * 0.45);
    output.data[index + 3] = 255;

    if (rawMask[pixel]) {
      output.data[index] = pixelDiff.data[index] ?? 255;
      output.data[index + 1] = pixelDiff.data[index + 1] ?? 0;
      output.data[index + 2] = pixelDiff.data[index + 2] ?? 96;
      output.data[index + 3] = 255;
    }
  }

  for (const region of regions) {
    drawRegionBox(output, region);
  }
  return output;
}

function drawRegionBox(png: PNG, region: DiffRegion): void {
  const padding = 3;
  const x = clamp(region.x - padding, 0, png.width - 1);
  const y = clamp(region.y - padding, 0, png.height - 1);
  const right = clamp(region.x + region.width - 1 + padding, 0, png.width - 1);
  const bottom = clamp(region.y + region.height - 1 + padding, 0, png.height - 1);

  drawRectangle(png, x, y, right, bottom, [0, 0, 0, 255], 3);
  drawRectangle(png, x, y, right, bottom, [255, 255, 255, 255], 1);
  drawNumberLabel(png, String(region.rank), x, y);
}

function drawRectangle(
  png: PNG,
  left: number,
  top: number,
  right: number,
  bottom: number,
  color: [number, number, number, number],
  thickness: number,
): void {
  for (let offset = 0; offset < thickness; offset += 1) {
    const l = clamp(left + offset, 0, png.width - 1);
    const r = clamp(right - offset, 0, png.width - 1);
    const t = clamp(top + offset, 0, png.height - 1);
    const b = clamp(bottom - offset, 0, png.height - 1);
    for (let x = l; x <= r; x += 1) {
      setPixel(png, x, t, color);
      setPixel(png, x, b, color);
    }
    for (let y = t; y <= b; y += 1) {
      setPixel(png, l, y, color);
      setPixel(png, r, y, color);
    }
  }
}

const DIGITS: Record<string, string[]> = {
  "0": ["111", "101", "101", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "010", "010", "111"],
  "2": ["111", "001", "001", "111", "100", "100", "111"],
  "3": ["111", "001", "001", "111", "001", "001", "111"],
  "4": ["101", "101", "101", "111", "001", "001", "001"],
  "5": ["111", "100", "100", "111", "001", "001", "111"],
  "6": ["111", "100", "100", "111", "101", "101", "111"],
  "7": ["111", "001", "001", "010", "010", "010", "010"],
  "8": ["111", "101", "101", "111", "101", "101", "111"],
  "9": ["111", "101", "101", "111", "001", "001", "111"],
};

function drawNumberLabel(png: PNG, text: string, anchorX: number, anchorY: number): void {
  const scale = 2;
  const padding = 3;
  const glyphWidth = 3 * scale;
  const gap = scale;
  const labelWidth = padding * 2 + text.length * glyphWidth + Math.max(0, text.length - 1) * gap;
  const labelHeight = padding * 2 + 7 * scale;
  const x = clamp(anchorX, 0, Math.max(0, png.width - labelWidth));
  const y = clamp(anchorY - labelHeight, 0, Math.max(0, png.height - labelHeight));

  fillRect(png, x, y, labelWidth, labelHeight, [0, 0, 0, 255]);
  let cursorX = x + padding;
  for (const character of text) {
    const glyph = DIGITS[character];
    if (!glyph) continue;
    for (let row = 0; row < glyph.length; row += 1) {
      const bits = glyph[row] ?? "";
      for (let column = 0; column < bits.length; column += 1) {
        if (bits[column] !== "1") continue;
        fillRect(
          png,
          cursorX + column * scale,
          y + padding + row * scale,
          scale,
          scale,
          [255, 255, 255, 255],
        );
      }
    }
    cursorX += glyphWidth + gap;
  }
}

function fillRect(
  png: PNG,
  x: number,
  y: number,
  width: number,
  height: number,
  color: [number, number, number, number],
): void {
  for (let currentY = y; currentY < y + height; currentY += 1) {
    for (let currentX = x; currentX < x + width; currentX += 1) {
      if (currentX < 0 || currentY < 0 || currentX >= png.width || currentY >= png.height) continue;
      setPixel(png, currentX, currentY, color);
    }
  }
}

function setPixel(
  png: PNG,
  x: number,
  y: number,
  color: [number, number, number, number],
): void {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const index = (y * png.width + x) * 4;
  png.data[index] = color[0];
  png.data[index + 1] = color[1];
  png.data[index + 2] = color[2];
  png.data[index + 3] = color[3];
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function formatPercent(value: number): string {
  return `${value.toFixed(4)}%`;
}
