import { type ResolvedRouteConfig } from "./config.js";
import type { QaReviewInput } from "./schemas.js";
export interface MaskRect {
    x: number;
    y: number;
    width: number;
    height: number;
}
export interface CaptureResult {
    png: Buffer;
    finalUrl: string;
    maskRects: MaskRect[];
}
export declare function capturePage(target: URL, input: QaReviewInput, config: ResolvedRouteConfig): Promise<CaptureResult>;
export declare function shutdownBrowser(): Promise<void>;
