import assert from "node:assert/strict";
import test from "node:test";
import { PNG } from "pngjs";
import { comparePngBuffers } from "./diff.js";

function makePng(
  width: number,
  height: number,
  paint?: (png: PNG) => void,
): Buffer {
  const png = new PNG({ width, height });
  for (let index = 0; index < png.data.length; index += 4) {
    png.data[index] = 255;
    png.data[index + 1] = 255;
    png.data[index + 2] = 255;
    png.data[index + 3] = 255;
  }
  paint?.(png);
  return PNG.sync.write(png);
}

function fillRect(
  png: PNG,
  x: number,
  y: number,
  width: number,
  height: number,
  rgba: [number, number, number, number],
): void {
  for (let currentY = y; currentY < y + height; currentY += 1) {
    for (let currentX = x; currentX < x + width; currentX += 1) {
      const index = (currentY * png.width + currentX) * 4;
      png.data[index] = rgba[0];
      png.data[index + 1] = rgba[1];
      png.data[index + 2] = rgba[2];
      png.data[index + 3] = rgba[3];
    }
  }
}

test("identical PNGs produce no issues", () => {
  const image = makePng(100, 80);
  const result = comparePngBuffers(image, image, { pixelThreshold: 0.1, maxRegions: 8 });

  assert.equal(result.changedPixels, 0);
  assert.equal(result.diffPercent, 0);
  assert.equal(result.dimensionsMatch, true);
  assert.deepEqual(result.regions, []);
  assert.deepEqual(
    { width: PNG.sync.read(result.annotatedPng).width, height: PNG.sync.read(result.annotatedPng).height },
    { width: 100, height: 80 },
  );
});

test("a solid changed block is measured and ranked deterministically", () => {
  const baseline = makePng(120, 80);
  const screenshot = makePng(120, 80, (png) => {
    fillRect(png, 20, 10, 40, 20, [0, 0, 0, 255]);
  });
  const result = comparePngBuffers(baseline, screenshot, {
    pixelThreshold: 0.1,
    maxRegions: 8,
  });

  assert.equal(result.changedPixels, 800);
  assert.equal(result.regions.length, 1);
  assert.deepEqual(
    {
      x: result.regions[0]?.x,
      y: result.regions[0]?.y,
      width: result.regions[0]?.width,
      height: result.regions[0]?.height,
      changedPixels: result.regions[0]?.changedPixels,
    },
    { x: 20, y: 10, width: 40, height: 20, changedPixels: 800 },
  );
  assert.equal(result.regions[0]?.rank, 1);
  assert.match(result.regions[0]?.description ?? "", /Dense block change/);
});

test("image dimension differences are always marked even when padding is the same color", () => {
  const baseline = makePng(10, 10);
  const screenshot = makePng(12, 10);
  const result = comparePngBuffers(baseline, screenshot, {
    pixelThreshold: 0.1,
    maxRegions: 8,
  });

  assert.equal(result.dimensionsMatch, false);
  assert.equal(result.changedPixels, 20);
  assert.deepEqual(result.comparedSize, { width: 12, height: 10 });
  assert.deepEqual(
    {
      x: result.regions[0]?.x,
      y: result.regions[0]?.y,
      width: result.regions[0]?.width,
      height: result.regions[0]?.height,
    },
    { x: 10, y: 0, width: 2, height: 10 },
  );
});

test("configured rectangles are ignored in both images", () => {
  const baseline = makePng(100, 100);
  const screenshot = makePng(100, 100, (png) => {
    fillRect(png, 20, 20, 30, 30, [0, 0, 0, 255]);
  });
  const result = comparePngBuffers(
    baseline,
    screenshot,
    { pixelThreshold: 0.1, maxRegions: 8 },
    [{ x: 20, y: 20, width: 30, height: 30 }],
  );

  assert.equal(result.changedPixels, 0);
  assert.deepEqual(result.regions, []);
});
