#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { shutdownBrowser } from "./browser.js";
import { runQaReview } from "./review.js";
import { QaReviewInputSchema, QaReviewOutputSchema, QaStoreBaselineInputSchema, QaStoreBaselineOutputSchema, } from "./schemas.js";
import { runQaStoreBaseline } from "./store-baseline.js";
const server = new McpServer({
    name: "qa-review-mcp",
    version: "1.2.0",
}, {
    instructions: "BASELINE WORKFLOW: this server never calls Figma. Before QA_STORE_BASELINE, use the separately attached Figma MCP server on the approved selection and obtain its PNG through get_screenshot or download_assets. Pass that exact inline base64 or temporary URL plus the Figma selection link to QA_STORE_BASELINE. Never use a browser screenshot as a baseline. Then use QA_REVIEW, fix ranked regions in order, and rerun until PASS. Do not replace a baseline merely to hide a failure.",
});
server.registerTool("QA_REVIEW", {
    title: "Deterministic browser visual QA review",
    description: "Capture a browser URL, compare it with the associated Figma-sourced PNG in qa-baselines.json, and return deterministic ranked issue regions plus an annotated pixel-diff image. Use after UI changes. Read Region 1 first, fix regions in rank order, then call QA_REVIEW again with the same inputs until PASS. Optional headers, cookies, localStorage, sessionStorage, and HTTP Basic credentials are supported. Stored provenance and the PNG SHA-256 are verified before comparison.",
    inputSchema: QaReviewInputSchema,
    outputSchema: QaReviewOutputSchema,
    annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
    },
}, async (input) => {
    try {
        const result = await runQaReview(input);
        return {
            content: [
                { type: "text", text: result.text },
                {
                    type: "image",
                    data: result.image.toString("base64"),
                    mimeType: "image/png",
                },
            ],
            structuredContent: result.structured,
        };
    }
    catch (error) {
        const message = sanitizeError(error);
        return {
            isError: true,
            content: [
                {
                    type: "text",
                    text: `QA_REVIEW ERROR\n${message}\n\nFix the configuration or browser state described above, then call QA_REVIEW again with the same URL.`,
                },
            ],
        };
    }
});
server.registerTool("QA_STORE_BASELINE", {
    title: "Store a PNG returned by the attached Figma MCP server",
    description: "Store and associate an approved PNG only after a separate Figma MCP call. First call Figma MCP get_screenshot or download_assets for the approved node. Then pass the exact returned PNG as pngBase64 or pngUrl, together with the Figma selection link. This tool has no Figma credentials and does not call Figma itself. It validates the PNG, writes it content-addressed, records Figma MCP provenance and SHA-256, and atomically updates qa-baselines.json. Never pass a browser screenshot or refresh a baseline merely to hide a QA_REVIEW failure.",
    inputSchema: QaStoreBaselineInputSchema,
    outputSchema: QaStoreBaselineOutputSchema,
    annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
    },
}, async (input) => {
    try {
        const result = await runQaStoreBaseline(input);
        return {
            content: [{ type: "text", text: result.text }],
            structuredContent: result.structured,
        };
    }
    catch (error) {
        const message = sanitizeError(error);
        return {
            isError: true,
            content: [
                {
                    type: "text",
                    text: `QA_STORE_BASELINE ERROR\n${message}\n\nNo manifest association is written until the PNG handoff from Figma MCP is validated. Correct the handoff or configuration, then call QA_STORE_BASELINE again.`,
                },
            ],
        };
    }
});
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
}
function sanitizeError(error) {
    const message = error instanceof Error ? error.message : String(error);
    return message.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, "").trim();
}
async function shutdown(signal) {
    await shutdownBrowser();
    await server.close().catch(() => undefined);
    process.exit(signal === "SIGINT" ? 130 : 143);
}
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
main().catch(async (error) => {
    console.error(sanitizeError(error));
    await shutdownBrowser();
    process.exit(1);
});
//# sourceMappingURL=index.js.map