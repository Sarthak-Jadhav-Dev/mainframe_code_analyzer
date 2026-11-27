/**
 * Assignment Mode — Document Parser
 * -----------------------------------
 * Extracts text, code blocks, rendered page images (compact JPEGs), and Z_IDs
 * from PDF and DOCX submissions with strict timeout & page-cap protections.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { getConfig } from "../../../config/settings.ts";
import type { ParsedDocument, ExtractedCodeBlock, ExtractedImage } from "./types.ts";

export interface ParseDocumentOptions {
    maxPages?: number;
    timeoutMs?: number;
    abortSignal?: AbortSignal;
    onProgress?: (page: number, total: number) => void;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    if (ms <= 0) return Promise.reject(new Error(`${label} timed out`));
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        promise.then(
            (val) => { clearTimeout(timer); resolve(val); },
            (err) => { clearTimeout(timer); reject(err); },
        );
    });
}

// ─── Student ID Patterns ───────────────────────────────────────────────────────
const IBM_Z_ID_PATTERN = /\bZ[\s-]?[0-9]{7,10}\b/gi;
const ACADEMIC_ID_PATTERN = /\b(?:roll\s*(?:no|num)?|prn|seat\s*(?:no)?|student\s*id)[\s_.:#-]*([A-Z0-9_-]{3,20})\b/gi;

// ─── Code Detection ───────────────────────────────────────────────────────────

const CODE_KEYWORD_PATTERNS = [
    /^(import |from |def |class |if __name__|async def )/m,
    /^(const |let |var |function |export |import |class |async function )/m,
    /^(public class |private |protected |void |int |String |#include )/m,
    /\b(IDENTIFICATION DIVISION|ENVIRONMENT DIVISION|DATA DIVISION|PROCEDURE DIVISION|WORKING-STORAGE|PERFORM |MOVE |DISPLAY )\b/im,
    /\b(IF\s+.*\s+THEN|END-IF|PERFORM\s+.*UNTIL|EVALUATE|END-EVALUATE)\b/im,
    /^\/\/[A-Z0-9$#@]+ +(JOB|EXEC|DD) /m,
    /^(\/\* REXX|say |do |end|if .* then|parse )/im,
    /^(SELECT |INSERT INTO|UPDATE |DELETE FROM|CREATE TABLE )/im,
];

function looksLikeCode(text: string): boolean {
    if (text.length < 15) return false;
    if (CODE_KEYWORD_PATTERNS.some((re) => re.test(text))) return true;

    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length >= 3) {
        const structuralLines = lines.filter((l) => /[;{}]$/.test(l) || /^(if|for|while|return|console\.)\b/i.test(l));
        if (structuralLines.length >= 2) return true;
    }

    return false;
}

function detectLanguage(code: string): string {
    const upper = code.toUpperCase();
    if (/IDENTIFICATION DIVISION|PROCEDURE DIVISION|DATA DIVISION|WORKING-STORAGE|PERFORM\s|DISPLAY\s/.test(upper)) return "COBOL";
    if (/^\/\/[A-Z0-9$#@]+ +(JOB|EXEC|DD)/m.test(upper)) return "JCL";
    if (/^(\/\* REXX|SAY |PARSE |DO )/m.test(upper)) return "REXX";
    if (/^(def |class |import |from |print\()/m.test(code)) return "Python";
    if (/^(public class|private |protected |void main)/m.test(code)) return "Java";
    if (/(#include|printf|scanf|int main)/m.test(code)) return "C/C++";
    if (/^(const |let |var |function |=>|async )/m.test(code)) return "JavaScript";
    if (/(interface |type |: string|: number|: boolean)/m.test(code)) return "TypeScript";
    if (/^(SELECT |INSERT |UPDATE |DELETE |CREATE TABLE)/im.test(code)) return "SQL";
    if (/(<html|<body|<div|<span)/i.test(code)) return "HTML";
    return "Unknown";
}

function hashCode(text: string): string {
    return crypto.createHash("md5").update(text).digest("hex").slice(0, 8).toUpperCase();
}

function extractCodeBlocksFromText(text: string, pageNumber = 1): ExtractedCodeBlock[] {
    const blocks: ExtractedCodeBlock[] = [];
    let blockIdx = 0;

    const fenceRe = /```[\w]*\n([\s\S]*?)```/g;
    let match: RegExpExecArray | null;
    while ((match = fenceRe.exec(text)) !== null) {
        const code = (match[1] ?? "").trim();
        if (code.length > 15 && looksLikeCode(code)) {
            const lang = detectLanguage(code);
            blocks.push({ index: blockIdx++, language: lang, code, source: "text", pageNumber, contentHash: hashCode(code) });
        }
    }

    if (blocks.length === 0) {
        for (const para of text.split(/\n{2,}/)) {
            const trimmed = para.trim();
            if (trimmed.length > 20 && looksLikeCode(trimmed)) {
                const lang = detectLanguage(trimmed);
                if (lang !== "Unknown") {
                    blocks.push({ index: blockIdx++, language: lang, code: trimmed, source: "text", pageNumber, contentHash: hashCode(trimmed) });
                }
            }
        }
    }

    return blocks;
}

function extractZIds(text: string, filePath = ""): string[] {
    const found = new Set<string>();

    for (const m of text.matchAll(IBM_Z_ID_PATTERN)) {
        found.add(m[0].replace(/[\s-]/g, "").toUpperCase());
    }

    for (const m of text.matchAll(ACADEMIC_ID_PATTERN)) {
        if (m[1] && m[1].length >= 3) {
            found.add(m[1].toUpperCase());
        }
    }

    if (found.size === 0 && filePath) {
        const basename = path.basename(filePath, path.extname(filePath));
        const nameMatch = basename.match(/^([A-Z0-9]+-[A-Z0-9]+-[A-Za-z0-9_]+)/i);
        if (nameMatch && nameMatch[1]) {
            found.add(nameMatch[1]);
        }
    }

    return [...found];
}

// ─── Canvas & PDF.js Helpers ──────────────────────────────────────────────────

async function loadCanvasAndPolyfills() {
    try {
        const canvasMod = await import("@napi-rs/canvas") as any;
        const createCanvas = canvasMod.createCanvas ?? canvasMod.default?.createCanvas;
        const loadImage = canvasMod.loadImage ?? canvasMod.default?.loadImage;

        // Ensure Node/Bun global geometry primitives exist for pdfjs-dist rendering
        if (!(globalThis as any).DOMMatrix && canvasMod.DOMMatrix) {
            (globalThis as any).DOMMatrix = canvasMod.DOMMatrix;
        }
        if (!(globalThis as any).Path2D && canvasMod.Path2D) {
            (globalThis as any).Path2D = canvasMod.Path2D;
        }
        if (!(globalThis as any).ImageData && canvasMod.ImageData) {
            (globalThis as any).ImageData = canvasMod.ImageData;
        }

        return {
            createCanvas: typeof createCanvas === "function" ? createCanvas : null,
            loadImage: typeof loadImage === "function" ? loadImage : null,
        };
    } catch {
        return { createCanvas: null, loadImage: null };
    }
}

function resolvePdfWorkerUrl(): string {
    try {
        const req = createRequire(import.meta.url);
        const workerPath = req.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
        return pathToFileURL(workerPath).href;
    } catch {
        return "pdfjs-dist/legacy/build/pdf.worker.mjs";
    }
}

/**
 * Downscale and JPEG-compress oversized embedded DOCX screenshots via @napi-rs/canvas.
 */
async function compressImageIfNeeded(
    rawBuffer: Buffer,
    fallbackMimeType: string,
): Promise<{ data: string; mimeType: string }> {
    if (rawBuffer.length <= 220 * 1024) {
        return { data: rawBuffer.toString("base64"), mimeType: fallbackMimeType };
    }

    try {
        const { createCanvas, loadImage } = await loadCanvasAndPolyfills();
        if (!createCanvas || !loadImage) {
            return { data: rawBuffer.toString("base64"), mimeType: fallbackMimeType };
        }

        const img = await loadImage(rawBuffer);
        const MAX_DIM = 1400;
        const scale = Math.min(1, MAX_DIM / Math.max(img.width || 1, img.height || 1));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));

        const canvas = createCanvas(targetW, targetH);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const jpegBuf: Buffer = canvas.toBuffer("image/jpeg", 82);
        return { data: jpegBuf.toString("base64"), mimeType: "image/jpeg" };
    } catch {
        return { data: rawBuffer.toString("base64"), mimeType: fallbackMimeType };
    }
}

// ─── PDF Parser (Single-Pass pdfjs-dist + @napi-rs/canvas) ──────────────────

async function parsePdf(filePath: string, options: ParseDocumentOptions): Promise<ParsedDocument> {
    const cfg = getConfig();
    const maxPages = options.maxPages ?? cfg.assignment.maxPdfPages ?? 12;
    const deadlineAt = Date.now() + (options.timeoutMs ?? 20_000);
    const buffer = fs.readFileSync(filePath);
    const warnings: string[] = [];
    let timedOut = false;

    const textParts: string[] = [];
    const textCodeBlocks: ExtractedCodeBlock[] = [];
    const images: ExtractedImage[] = [];
    let pageCount = 1;
    let loadingTask: any = null;
    let pdfDoc: any = null;

    try {
        if (options.abortSignal?.aborted || Date.now() >= deadlineAt) {
            return {
                filePath,
                fileType: "pdf",
                fullText: "",
                textCodeBlocks: [],
                images: [],
                zIds: extractZIds("", filePath),
                pageCount: 1,
                warnings: ["PDF parsing skipped: time limit reached"],
                timedOut: true,
            };
        }

        const { createCanvas } = await loadCanvasAndPolyfills();
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs" as string);
        pdfjs.GlobalWorkerOptions.workerSrc = resolvePdfWorkerUrl();

        loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer), verbosity: 0 });
        const initBudget = Math.min(8000, Math.max(500, deadlineAt - Date.now()));
        pdfDoc = await withTimeout(loadingTask.promise, initBudget, "PDF load");
        pageCount = pdfDoc.numPages || 1;

        const pagesToProcess = Math.min(pageCount, maxPages);
        if (pageCount > maxPages) {
            warnings.push(`PDF has ${pageCount} pages; scanning first ${maxPages} pages for speed (configurable in Settings).`);
        }

        for (let pageNum = 1; pageNum <= pagesToProcess; pageNum++) {
            const remMs = deadlineAt - Date.now();
            if (options.abortSignal?.aborted || remMs < 400) {
                timedOut = true;
                warnings.push(`PDF parsing stopped after ${pageNum - 1}/${pagesToProcess} pages due to time budget.`);
                break;
            }

            options.onProgress?.(pageNum, pagesToProcess);

            const page = await withTimeout<any>(pdfDoc.getPage(pageNum), Math.min(4000, remMs), `PDF page ${pageNum}`);

            // 1. Extract selectable text cleanly on this page
            try {
                const tc = await withTimeout<any>(page.getTextContent(), Math.min(3000, Math.max(400, deadlineAt - Date.now())), `PDF text p.${pageNum}`);
                const pageText = (tc.items || [])
                    .map((item: any) => (item.str || "") + (item.hasEOL ? "\n" : " "))
                    .join("")
                    .trim();
                if (pageText) {
                    textParts.push(pageText);
                    const blocks = extractCodeBlocksFromText(pageText, pageNum);
                    for (const b of blocks) {
                        b.index = textCodeBlocks.length;
                        textCodeBlocks.push(b);
                    }
                }
            } catch {
                // Non-fatal text failure on single page
            }

            // 2. Render page to compact JPEG for Vision OCR
            if (createCanvas) {
                const renderBudget = deadlineAt - Date.now();
                if (renderBudget < 400) {
                    timedOut = true;
                    warnings.push(`PDF rendering stopped after ${pageNum - 1}/${pagesToProcess} pages due to time budget.`);
                    try { page.cleanup(); } catch {}
                    break;
                }

                try {
                    const baseVp = page.getViewport({ scale: 1.0 });
                    const targetScale = Math.min(1.4, 1400 / Math.max(1, baseVp.width));
                    const viewport = page.getViewport({ scale: Math.max(0.8, targetScale) });

                    const w = Math.max(1, Math.ceil(viewport.width));
                    const h = Math.max(1, Math.ceil(viewport.height));
                    const canvas = createCanvas(w, h);
                    const ctx = canvas.getContext("2d");
                    ctx.fillStyle = "#ffffff";
                    ctx.fillRect(0, 0, w, h);

                    await withTimeout(
                        page.render({ canvasContext: ctx, viewport }).promise,
                        Math.min(5000, renderBudget),
                        `Render p.${pageNum}`,
                    );

                    const imgBuffer: Buffer = canvas.toBuffer("image/jpeg", 82);
                    images.push({
                        pageNumber: pageNum,
                        data: imgBuffer.toString("base64"),
                        mimeType: "image/jpeg",
                    });
                } catch (renderErr) {
                    warnings.push(`Page ${pageNum} render warning: ${renderErr instanceof Error ? renderErr.message : String(renderErr)}`);
                }
            }

            try { page.cleanup(); } catch {}
        }
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("timed out")) timedOut = true;
        warnings.push(`PDF parse warning: ${msg}`);

        // Fallback to pdf-parse v2 PDFParse text extraction if pdfjs failed unexpectedly
        if (textParts.length === 0) {
            try {
                const mod = await import("pdf-parse");
                const PDFParseCtor = (mod as any).PDFParse;
                if (typeof PDFParseCtor === "function") {
                    const fallbackParser = new PDFParseCtor({ data: buffer });
                    const textRes = await withTimeout<any>(fallbackParser.getText({ first: maxPages }), 6000, "Fallback PDF text");
                    if (textRes?.text) textParts.push(textRes.text);
                    if (textRes?.total) pageCount = textRes.total;
                    await fallbackParser.destroy().catch(() => {});
                }
            } catch { /* ignore */ }
        }
    } finally {
        try { await pdfDoc?.cleanup?.(); } catch {}
        try { await loadingTask?.destroy?.(); } catch {}
    }

    const fullText = textParts.join("\n\n");
    const finalTextBlocks = textCodeBlocks.length > 0 ? textCodeBlocks : extractCodeBlocksFromText(fullText, 1);
    const zIds = extractZIds(fullText, filePath);

    return {
        filePath,
        fileType: "pdf",
        fullText,
        textCodeBlocks: finalTextBlocks,
        images,
        zIds,
        pageCount,
        warnings: warnings.length > 0 ? warnings : undefined,
        timedOut,
    };
}

// ─── DOCX Parser ──────────────────────────────────────────────────────────────

async function parseDocx(filePath: string, options: ParseDocumentOptions): Promise<ParsedDocument> {
    const cfg = getConfig();
    const maxImages = options.maxPages ?? cfg.assignment.maxPdfPages ?? 12;
    const deadlineAt = Date.now() + (options.timeoutMs ?? 20_000);
    const mammoth = await import("mammoth");
    const buffer  = fs.readFileSync(filePath);
    const warnings: string[] = [];

    let htmlResult  = { value: "" };
    let rawTextResult = { value: "" };

    try {
        const docxBudget = Math.min(10_000, Math.max(1000, deadlineAt - Date.now()));
        [htmlResult, rawTextResult] = await withTimeout(
            Promise.all([
                mammoth.convertToHtml({ buffer }),
                mammoth.extractRawText({ buffer }),
            ]),
            docxBudget,
            "DOCX text parsing",
        );
    } catch { /* ignore */ }

    const fullText = rawTextResult.value || "";
    const html     = htmlResult.value     || "";

    const preBlocks: ExtractedCodeBlock[] = [];
    let blockIdx = 0;
    const preRe = /<(?:pre|code)[^>]*>([\s\S]*?)<\/(?:pre|code)>/gi;
    let match: RegExpExecArray | null;
    while ((match = preRe.exec(html)) !== null) {
        const raw = match[1]!.replace(/<[^>]+>/g, "").trim();
        if (raw.length > 15 && looksLikeCode(raw)) {
            const lang = detectLanguage(raw);
            if (lang !== "Unknown") {
                preBlocks.push({ index: blockIdx++, language: lang, code: raw, source: "text", pageNumber: 1, contentHash: hashCode(raw) });
            }
        }
    }

    const textCodeBlocks = preBlocks.length > 0 ? preBlocks : extractCodeBlocksFromText(fullText, 1);
    const zIds  = extractZIds(fullText, filePath);
    const images: ExtractedImage[] = [];

    try {
        const AdmZipModule = await import("adm-zip");
        const AdmZip = (AdmZipModule as any).default ?? AdmZipModule;
        const zip = new AdmZip(buffer as unknown as Buffer);
        const mediaEntries: Array<{ name: string; data: Buffer }> = [];

        for (const entry of zip.getEntries()) {
            const name = entry.entryName.toLowerCase();
            if (name.startsWith("word/media/") && /\.(png|jpg|jpeg|gif|bmp|tiff|webp)$/.test(name)) {
                const entryData = entry.getData();
                if (entryData.length >= 8192) {
                    mediaEntries.push({ name, data: entryData });
                }
            }
        }

        if (mediaEntries.length > maxImages) {
            warnings.push(`DOCX contains ${mediaEntries.length} embedded images; OCR limited to largest ${maxImages} images for speed.`);
            mediaEntries.sort((a, b) => b.data.length - a.data.length);
        }

        const selectedEntries = mediaEntries.slice(0, maxImages);
        for (let imgIdx = 0; imgIdx < selectedEntries.length; imgIdx++) {
            if (options.abortSignal?.aborted || Date.now() >= deadlineAt) {
                warnings.push(`DOCX image unpacking stopped after ${imgIdx}/${selectedEntries.length} images due to time budget.`);
                break;
            }
            const item = selectedEntries[imgIdx]!;
            const ext = path.extname(item.name).slice(1).toLowerCase();
            const rawMime = ext === "jpg" ? "image/jpeg" : `image/${ext}`;
            const optimized = await compressImageIfNeeded(item.data, rawMime);
            images.push({
                pageNumber: Math.floor(imgIdx / 2) + 1,
                data: optimized.data,
                mimeType: optimized.mimeType,
            });
        }
    } catch { /* adm-zip not available */ }

    return {
        filePath,
        fileType: "docx",
        fullText,
        textCodeBlocks,
        images,
        zIds,
        pageCount: Math.max(1, Math.ceil(images.length / 2)),
        warnings: warnings.length > 0 ? warnings : undefined,
    };
}

// ─── Public API ───────────────────────────────────────────────────────────────

export async function parseDocument(filePath: string, options: ParseDocumentOptions = {}): Promise<ParsedDocument> {
    const ext = path.extname(filePath).toLowerCase();
    if (!fs.existsSync(filePath)) throw new Error(`Document not found: ${filePath}`);
    if (ext === ".pdf")  return parsePdf(filePath, options);
    if (ext === ".docx") return parseDocx(filePath, options);
    throw new Error(`Unsupported file type: ${ext}. Only .pdf and .docx are supported.`);
}

export async function canRenderPdfPages(): Promise<boolean> {
    try {
        const { createCanvas } = await loadCanvasAndPolyfills();
        if (!createCanvas) return false;
        await import("pdfjs-dist/legacy/build/pdf.mjs" as string);
        return true;
    } catch {
        return false;
    }
}

export const SUPPORTED_EXTENSIONS = [".pdf", ".docx"];
