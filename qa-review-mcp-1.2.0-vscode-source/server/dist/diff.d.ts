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
    screenshotSize: {
        width: number;
        height: number;
    };
    baselineSize: {
        width: number;
        height: number;
    };
    comparedSize: {
        width: number;
        height: number;
    };
    dimensionsMatch: boolean;
    changedPixels: number;
    diffPercent: number;
    regions: DiffRegion[];
}
export declare function comparePngBuffers(baselineBuffer: Buffer, screenshotBuffer: Buffer, options: DiffOptions, maskRects?: MaskRect[]): DiffResult;
