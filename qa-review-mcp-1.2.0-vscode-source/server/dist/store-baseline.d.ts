import { type FigmaHandoffDependencies } from "./figma.js";
import { type QaStoreBaselineInput, type QaStoreBaselineOutput } from "./schemas.js";
export interface StoreBaselineResult {
    text: string;
    structured: QaStoreBaselineOutput;
}
export interface StoreBaselineDependencies extends FigmaHandoffDependencies {
}
export declare function runQaStoreBaseline(input: QaStoreBaselineInput, dependencies?: StoreBaselineDependencies): Promise<StoreBaselineResult>;
