import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { getConfig } from "../config/settings.ts";

export function hasOpenRouterKey(): boolean {
    const cfg = getConfig();
    const apiKey = cfg.openRouterApiKey || process.env.OPENROUTER_API_KEY || process.env.api_Key;
    return Boolean(apiKey && apiKey.trim().length > 0);
}

function resolveApiKey(): string {
    const cfg = getConfig();
    const apiKey = (cfg.openRouterApiKey || process.env.OPENROUTER_API_KEY || process.env.api_Key || "").trim();
    if (!apiKey) {
        throw new Error("OpenRouter API key is not configured. Open Settings to configure your API key.");
    }
    return apiKey;
}

export async function getAgentModel() {
    const cfg = getConfig();
    const apiKey = resolveApiKey();
    const provider = createOpenRouter({ apiKey });
    const modelId = cfg.defaultModel || process.env.default_mode || "openrouter/free";

    return provider(modelId);
}

export async function getVisionModel() {
    const cfg = getConfig();
    const apiKey = resolveApiKey();
    const provider = createOpenRouter({ apiKey });
    const modelId = cfg.visionModel || process.env.VISION_MODEL || cfg.defaultModel || process.env.default_mode || "openrouter/free";

    return provider(modelId);
}