import type { FigmaMcpBaselineSource, QaStoreBaselineInput } from "./schemas.js";
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export interface FigmaHandoffDependencies {
    fetchImpl?: FetchLike;
    now?: () => Date;
    assertRemoteUrl?: (url: URL) => Promise<void>;
}
export interface FigmaMcpPngHandoff {
    png: Buffer;
    source: FigmaMcpBaselineSource;
}
export interface FigmaNodeReference {
    figmaUrl: string;
    fileKey: string;
    nodeId: string;
    version?: string;
}
/**
 * Consumes, but never requests, Figma design data. The caller must first use
 * its attached Figma MCP server and pass the returned PNG bytes or temporary URL.
 */
export declare function consumeFigmaMcpPng(input: QaStoreBaselineInput, dependencies?: FigmaHandoffDependencies): Promise<FigmaMcpPngHandoff>;
export declare function parseFigmaNodeReference(rawUrl: string, explicitNodeId?: string, explicitVersion?: string): FigmaNodeReference;
