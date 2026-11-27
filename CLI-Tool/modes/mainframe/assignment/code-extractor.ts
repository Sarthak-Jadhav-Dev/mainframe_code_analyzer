/**
 * Assignment Mode — Code Extractor (AI Vision / OCR)
 * ---------------------------------------------------
 * Sends document images to an AI vision model to extract code from screenshots.
 * Uses a bounded worker pool, strict per-call AbortSignals, and fatal-error
 * short-circuiting so OCR never stalls indefinitely.
 */

import crypto from "node:crypto";
import { generateText } from "ai";
import { getVisionModel, hasOpenRouterKey } from "../../../ai/ai.config.ts";
import type { ParsedDocument, ExtractedCodeBlock, ExtractedImage } from "./types.ts";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function hashCode(text: string): string {
    return crypto.createHash("md5").update(text).digest("hex").slice(0, 8).toUpperCase();
}

function detectLanguageFromOcr(code: string): string {
    const upper = code.toUpperCase();
    if (/IDENTIFICATION DIVISION|PROCEDURE DIVISION|DATA DIVISION|WORKING-STORAGE|PERFORM\s|DISPLAY\s/.test(upper)) return "COBOL";
    if (/^\/\/[A-Z0-9$#@]+ +(JOB|EXEC|DD)/m.test(upper)) return "JCL";
    if (/REXX|SAY |PARSE VAR|DO WHILE|DO FOREVER/.test(upper)) return "REXX";
    if (/^(def |class |import |from |print\()/m.test(code)) return "Python";
    if (/public class|void main|System\.out|@Override/.test(code)) return "Java";
    if (/#include|int main\(|printf\(|scanf\(/.test(code)) return "C/C++";
    if (/^(const |let |var |function |=>|async )/m.test(code)) return "JavaScript";
    if (/(interface |type .* = |: string|: number)/.test(code)) return "TypeScript";
    if (/^(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE)/im.test(code)) return "SQL";
    return "Unknown";
}

function isFatalModelOrAuthError(err: unknown): string | null {
    const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
    if (msg.includes("api key is not configured") || msg.includes("401") || msg.includes("unauthorized") || msg.includes("invalid api key")) {
        return "OpenRouter authentication failed (invalid or missing API key)";
    }
    if (msg.includes("402") || msg.includes("insufficient credits") || msg.includes("payment required")) {
        return "OpenRouter credit quota exceeded";
    }
    if (msg.includes("does not support image") || msg.includes("image input") || msg.includes("vision") && msg.includes("not support") || msg.includes("no endpoints found")) {
        return "Selected model does not support Vision/OCR image inputs (configure a Vision model in Settings)";
    }
    return null;
}

function linkAbortSignals(...signals: Array<AbortSignal | undefined>): AbortSignal {
    const valid = signals.filter(Boolean) as AbortSignal[];
    if (valid.length === 1) return valid[0]!;
    if (typeof AbortSignal.any === "function") {
        return AbortSignal.any(valid);
    }
    const ctrl = new AbortController();
    for (const sig of valid) {
        if (sig.aborted) {
            ctrl.abort(sig.reason);
            return ctrl.signal;
        }
        sig.addEventListener("abort", () => ctrl.abort(sig.reason), { once: true });
    }
    return ctrl.signal;
}

// ─── OCR via AI Vision ───────────────────────────────────────────────────────

async function extractCodeFromImage(
    image: ExtractedImage,
    pageNumber: number,
    blockStartIndex: number,
    deadlineAt: number,
    abortSignal: AbortSignal,
): Promise<{ blocks: ExtractedCodeBlock[]; fatalReason?: string; timedOut?: boolean }> {
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const remainingMs = deadlineAt - Date.now();
        if (abortSignal.aborted || remainingMs < 1500) {
            return { blocks: [], timedOut: true };
        }

        const perImageTimeout = Math.min(18_000, remainingMs);
        const callSignal = linkAbortSignals(abortSignal, AbortSignal.timeout(perImageTimeout));

        try {
            const model = await getVisionModel();

            const { text } = await generateText({
                model,
                maxRetries: 0, // Prevent hidden multi-attempt backoff stalls inside AI SDK
                abortSignal: callSignal,
                timeout: perImageTimeout,
                messages: [
                    {
                        role: "user",
                        content: [
                            {
                                type: "image",
                                image: `data:${image.mimeType};base64,${image.data}`,
                            },
                            {
                                type: "text",
                                text: [
                                    "Extract ALL visible source code verbatim from this student assignment screenshot.",
                                    "Rules:",
                                    "1. Output ONLY pure source code (strip UI chrome, titlebars, and gutter line numbers).",
                                    "2. Preserve COBOL/JCL/REXX/code keywords and indentation.",
                                    "3. Separate multiple distinct blocks with '--- CODE BLOCK ---'.",
                                    "4. If no code is visible, reply with ONLY: NO_CODE",
                                    "5. Do not wrap in markdown fences or add commentary.",
                                ].join("\n"),
                            },
                        ],
                    },
                ],
            });

            if (!text || text.trim() === "NO_CODE" || text.trim().length < 10) {
                return { blocks: [] };
            }

            const rawBlocks = text.split(/---\s*CODE BLOCK\s*---/i);
            const results: ExtractedCodeBlock[] = [];

            let idx = blockStartIndex;
            for (const rawCode of rawBlocks) {
                const code = rawCode.replace(/```[a-z]*\n?/gi, "").replace(/```/g, "").trim();
                if (code.length < 10) continue;
                results.push({
                    index: idx++,
                    language: detectLanguageFromOcr(code),
                    code,
                    source: "ocr",
                    pageNumber,
                    contentHash: hashCode(code),
                });
            }

            return { blocks: results };
        } catch (err) {
            const fatal = isFatalModelOrAuthError(err);
            if (fatal) {
                return { blocks: [], fatalReason: fatal };
            }

            if (abortSignal.aborted || deadlineAt - Date.now() < 6000 || attempt === maxAttempts) {
                const msg = err instanceof Error ? err.message : String(err);
                return {
                    blocks: [],
                    timedOut: msg.toLowerCase().includes("abort") || msg.toLowerCase().includes("timeout"),
                };
            }

            await new Promise((resolve) => setTimeout(resolve, 400));
        }
    }

    return { blocks: [] };
}

// ─── Deduplication ───────────────────────────────────────────────────────────

function deduplicateBlocks(blocks: ExtractedCodeBlock[]): ExtractedCodeBlock[] {
    const seen = new Set<string>();
    const unique: ExtractedCodeBlock[] = [];
    let idx = 0;
    for (const block of blocks) {
        if (!seen.has(block.contentHash)) {
            seen.add(block.contentHash);
            unique.push({ ...block, index: idx++ });
        }
    }
    return unique;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface ExtractCodeOptions {
    timeoutMs?: number;
    abortSignal?: AbortSignal;
}

export interface CodeExtractionResult {
    allBlocks: ExtractedCodeBlock[];
    textBlocks: ExtractedCodeBlock[];
    ocrBlocks: ExtractedCodeBlock[];
    duplicatesRemoved: number;
    imagesProcessed: number;
    timedOut?: boolean;
    warnings?: string[];
}

/**
 * Extract all code blocks from a parsed document using a bounded worker pool.
 */
export async function extractAllCodeBlocks(
    parsedDoc: ParsedDocument,
    onProgress?: (done: number, total: number, source: string) => void,
    options: ExtractCodeOptions = {},
): Promise<CodeExtractionResult> {
    const textBlocks = parsedDoc.textCodeBlocks;
    const warnings: string[] = [];

    if (parsedDoc.images.length === 0) {
        const unique = deduplicateBlocks(textBlocks);
        return {
            allBlocks: unique,
            textBlocks,
            ocrBlocks: [],
            duplicatesRemoved: textBlocks.length - unique.length,
            imagesProcessed: 0,
        };
    }

    if (!hasOpenRouterKey()) {
        const unique = deduplicateBlocks(textBlocks);
        warnings.push("AI Vision OCR skipped: OpenRouter API key is not configured.");
        return {
            allBlocks: unique,
            textBlocks,
            ocrBlocks: [],
            duplicatesRemoved: textBlocks.length - unique.length,
            imagesProcessed: 0,
            warnings,
        };
    }

    const total = parsedDoc.images.length;
    const startAt = Date.now();
    const timeoutMs = options.timeoutMs ?? 45_000;
    const deadlineAt = startAt + timeoutMs;

    const phaseController = new AbortController();
    const deadlineTimer = setTimeout(() => phaseController.abort(new Error("OCR_TIMEOUT")), timeoutMs);
    const parentAbortHandler = () => phaseController.abort(options.abortSignal?.reason);
    options.abortSignal?.addEventListener("abort", parentAbortHandler, { once: true });

    const perImageResults: ExtractedCodeBlock[][] = Array.from({ length: total }, () => []);
    let nextIdx = 0;
    let completedCount = 0;
    let imagesAttemptedSucceeded = 0;
    let timedOut = false;
    let fatalReason: string | null = null;

    const CONCURRENCY = Math.min(4, total);

    async function worker(): Promise<void> {
        while (true) {
            if (phaseController.signal.aborted || fatalReason || Date.now() >= deadlineAt) {
                if (Date.now() >= deadlineAt || phaseController.signal.aborted) timedOut = true;
                return;
            }
            const idx = nextIdx++;
            if (idx >= total) return;

            const img = parsedDoc.images[idx]!;
            const res = await extractCodeFromImage(
                img,
                img.pageNumber,
                textBlocks.length + idx * 5,
                deadlineAt,
                phaseController.signal,
            );

            if (res.fatalReason) {
                fatalReason = res.fatalReason;
                phaseController.abort(new Error(res.fatalReason));
                return;
            }

            if (res.timedOut) {
                timedOut = true;
            } else {
                imagesAttemptedSucceeded++;
            }

            perImageResults[idx] = res.blocks;
            completedCount++;
            const elapsedSec = Math.round((Date.now() - startAt) / 1000);
            onProgress?.(completedCount, total, `Page ${img.pageNumber} (${elapsedSec}s)`);
        }
    }

    try {
        await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    } finally {
        clearTimeout(deadlineTimer);
        options.abortSignal?.removeEventListener("abort", parentAbortHandler);
    }

    if (fatalReason) {
        warnings.push(`AI Vision OCR stopped: ${fatalReason}`);
    }
    if (timedOut) {
        warnings.push(`AI Vision OCR reached time limit after processing ${completedCount}/${total} image(s); proceeding with extracted results.`);
    }

    const ocrBlocks = perImageResults.flat();
    const combined = [...textBlocks, ...ocrBlocks];
    const unique = deduplicateBlocks(combined);

    return {
        allBlocks: unique,
        textBlocks,
        ocrBlocks,
        duplicatesRemoved: combined.length - unique.length,
        imagesProcessed: imagesAttemptedSucceeded,
        timedOut,
        warnings: warnings.length > 0 ? warnings : undefined,
    };
}
