import type { FigmaBaselineSource, QaReviewInput, QaReviewOutput } from "./schemas.js";
export interface ReviewResult {
    text: string;
    image: Buffer;
    structured: QaReviewOutput;
}
export declare function runQaReview(input: QaReviewInput): Promise<ReviewResult>;
export declare function assertBaselineIntegrity(baselineBuffer: Buffer, source: FigmaBaselineSource | undefined): void;
