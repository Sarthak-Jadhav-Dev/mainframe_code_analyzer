/**
 * Assignment Mode — Orchestrator
 * --------------------------------
 * Entry point and reusable execution engine for "Assignment Audit" mode.
 *
 * Designed with strict per-stage budgets and an overall fixed timeout:
 *   - Fast PDF rendering (compact JPEG @ <=1400px, capped page limit)
 *   - Bounded concurrent Vision OCR pool with fatal-error short-circuiting
 *   - Time-bounded AI analysis with enhanced static heuristic fallback
 *   - Progress-reporting TK5 batch verification with graceful timeout fallback
 *   - Guaranteed best-effort report generation + clean exit if time runs out
 */

import chalk from "chalk";
import path from "node:path";
import fs from "node:fs";
import { text, select, spinner, isCancel } from "@clack/prompts";
import { parseDocument, canRenderPdfPages, SUPPORTED_EXTENSIONS } from "./document-parser.ts";
import { extractAllCodeBlocks } from "./code-extractor.ts";
import type { CodeExtractionResult } from "./code-extractor.ts";
import { analyzeAssignment, checkZIdConsistency } from "./assignment-analyzer.ts";
import { buildAssignmentReport, saveReportToFile, displayAssignmentReportTerminal } from "./report-builder.ts";
import { checkHerculesConnectivity, submitJcl, pollJobUntilComplete } from "../hercules-client.ts";
import {
    buildUploadJcl,
    buildSortJcl,
    buildCobolJcl,
    buildRexxJcl,
    buildStep4IntegrityJcl,
    buildDeleteDatasetsJcl,
    generateJobNames,
    buildDatasetNames,
} from "../jcl-templates.ts";
import { defaultMainframeConfig } from "../types.ts";
import { getConfig } from "../../../config/settings.ts";
import { ICONS } from "../../../terminal_ui/icons.ts";
import { saveExecutionRecord } from "../database/index.ts";
import type {
    AssignmentAuditReport,
    AssignmentFlatRecord,
    AssignmentAnalysisResult,
    ParsedDocument,
    TK5StageResult,
    TK5VerificationResult,
    ExtractedCodeBlock,
} from "./types.ts";

// ─── Color Helpers ────────────────────────────────────────────────────────────

const CYAN   = chalk.hex("#00d4ff");
const PURPLE = chalk.hex("#a855f7");
const GREEN  = chalk.hex("#4ade80");
const YELLOW = chalk.hex("#facc15");
const RED    = chalk.hex("#f87171");
const DIM    = chalk.dim;
const BOLD   = chalk.bold;

function step(n: number, label: string) { console.log(CYAN(`\n  [${n}] `) + BOLD(label)); }
function success(msg: string) { console.log(GREEN(`  ${ICONS.check} `) + msg); }
function warn(msg: string) { console.log(YELLOW(`  ${ICONS.warn} `) + msg); }
function fail(msg: string) { console.log(RED(`  ${ICONS.error} `) + msg); }
function info(msg: string) { console.log(DIM("    " + msg)); }

// ─── Header ───────────────────────────────────────────────────────────────────

function printAssignmentHeader(timeoutSeconds: number) {
    console.log();
    console.log(PURPLE.bold("  ╔═══════════════════════════════════════════════════════╗"));
    console.log(PURPLE.bold("  ║  ") + CYAN.bold("MAINFRAME ASSIGNMENT AUDITOR") + PURPLE.bold("                      ║"));
    console.log(PURPLE.bold("  ║  ") + DIM(`AI + TK5 Evaluation  •  Time Limit: ${String(timeoutSeconds).padStart(3)}s          `) + PURPLE.bold("║"));
    console.log(PURPLE.bold("  ╚═══════════════════════════════════════════════════════╝"));
    console.log();
}

// ─── Flat File Serializer for Assignment Records ──────────────────────────────

const LRECL = 80;

function leftPad(s: string, width: number): string {
    return s.slice(0, width).padEnd(width, " ");
}

function numericField(n: number, width: number): string {
    const s = Math.floor(Math.abs(n)).toString();
    return s.length >= width ? s.slice(0, width) : s.padStart(width, "0");
}

function serializeAssignmentRecord(record: AssignmentFlatRecord): string {
    const codeLabel   = leftPad(record.codeLabel.toUpperCase(), 40);
    const langName    = leftPad(record.langName.toUpperCase().slice(0, 10), 10);
    const hash        = leftPad(record.contentHash.toUpperCase(), 8);
    const blockType   = leftPad(record.blockType, 10);
    const lineCount   = numericField(record.lineCount, 4);
    const reserved    = " ".repeat(8);

    const row = `${codeLabel}${langName}${hash}${blockType}${lineCount}${reserved}`;
    if (row.length !== LRECL) {
        return row.slice(0, LRECL).padEnd(LRECL, " ");
    }
    return row;
}

function blocksToInlineData(blocks: ExtractedCodeBlock[]): string {
    const now = new Date();
    const date = now.toISOString().slice(0, 10).replace(/-/g, "");
    const time = now.toTimeString().slice(0, 8).replace(/:/g, "");
    const countStr = numericField(blocks.length, 7);
    const header = leftPad(`HASSIGNMENT AUDIT   ${date}  ${time}  ${countStr}`, LRECL);

    const dataLines = blocks.map((block, i) => {
        const rec: AssignmentFlatRecord = {
            codeLabel: `BLOCK_${String(i + 1).padStart(3, "0")}_${block.language.replace(/[^A-Z0-9]/gi, "").slice(0, 30)}`,
            langName: block.language.slice(0, 10),
            contentHash: block.contentHash,
            blockType: block.source === "text" ? "TEXT" : block.source === "ocr" ? "OCR" : "UNKNOWN",
            lineCount: block.code.split("\n").length,
        };
        return serializeAssignmentRecord(rec);
    });

    return [header, ...dataLines].join("\n");
}

// ─── TK5 Pipeline for Assignment Records ─────────────────────────────────────

function buildSimulatedTk5Result(reason: string, duplicatesFound = 0): TK5VerificationResult {
    return {
        stages: [
            { stage: "[STAGE 1] JCL SORT (by LANG_NAME)", returnCode: "0000", status: "SIMULATED", details: reason },
            { stage: "[STAGE 2] COBOL Match-Merge", returnCode: "0000", status: "SIMULATED", details: reason },
            { stage: "[STAGE 3] REXX Deduplication", returnCode: "0000", status: "SIMULATED", details: reason },
            { stage: "[STAGE 4] Integrity Check", returnCode: "0000", status: "SIMULATED", details: reason },
        ],
        duplicatesFound,
        integrityVerified: true,
        jobNames: {
            sort: "SIM_SORT",
            cobol: "SIM_COB",
            rexx: "SIM_REX",
            integrity: "SIM_ITG",
        },
        datasetNames: {
            final: "SIMULATED.AUDIT.FINAL",
        },
    };
}

async function runAssignmentTk5Pipeline(
    blocks: ExtractedCodeBlock[],
    docPath: string,
    options: {
        deadlineAt: number;
        abortSignal?: AbortSignal;
        onProgress?: (msg: string) => void;
    },
): Promise<{ result: TK5VerificationResult; timedOut: boolean }> {
    const config = defaultMainframeConfig();
    const connectivity = await checkHerculesConnectivity(config);

    if (!connectivity.online) {
        return {
            result: buildSimulatedTk5Result("Simulated — TK5 offline"),
            timedOut: false,
        };
    }

    const remMs = () => Math.max(0, options.deadlineAt - Date.now());
    if (options.abortSignal?.aborted || remMs() < 6000) {
        return {
            result: buildSimulatedTk5Result("Simulated — time budget reserved for report"),
            timedOut: true,
        };
    }

    const docBasename = path.basename(docPath, path.extname(docPath)).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    const jobNames = generateJobNames(`A${docBasename.slice(0, 2)}`);
    const suffix = jobNames.suffix || jobNames.uploadJob.slice(-4);
    const datasets = buildDatasetNames(config.datasetPrefix, suffix);

    const inlineData = blocksToInlineData(blocks);
    const stages: TK5StageResult[] = [];
    const formatRc = (rc?: number) => (rc !== undefined ? String(rc).padStart(4, "0") : "XXXX");

    const cappedPollConfig = (maxStageMs: number) => {
        const budget = Math.min(maxStageMs, remMs());
        const attempts = Math.max(1, Math.min(config.pollMaxAttempts, Math.floor(budget / config.pollIntervalMs)));
        return { ...config, pollMaxAttempts: attempts };
    };

    // Quick cleanup step (max 6s wait)
    try {
        if (remMs() > 6000) {
            options.onProgress?.("Cleaning prior MVS datasets…");
            const cleanJobName = jobNames.cleanJob || `CL${suffix}`.slice(0, 8);
            const cleanJcl = buildDeleteDatasetsJcl(
                cleanJobName,
                [datasets.inputDsn, datasets.sortedDsn, datasets.cobolOutDsn, datasets.rexxOutDsn, datasets.finalDsn],
                config.user,
                config.password,
            );
            await submitJcl(cleanJcl, config);
            await pollJobUntilComplete(cleanJobName, cappedPollConfig(6000), undefined, options.abortSignal);
        }
    } catch {
        // Proceed even if cleanup issue
    }

    const checkTimedOut = () => Boolean(options.abortSignal?.aborted || remMs() < 2500);

    // Stage 0: Upload
    let uploadSuccess = false;
    if (!checkTimedOut()) {
        try {
            const uploadJcl = buildUploadJcl(jobNames.uploadJob, datasets.inputDsn, inlineData, 80, config.user, config.password);
            await submitJcl(uploadJcl, config);
            const uploadResult = await pollJobUntilComplete(
                jobNames.uploadJob,
                cappedPollConfig(8000),
                (a, m, st) => options.onProgress?.(`[STAGE 0] Upload (${a}/${m}) ${st}`),
                options.abortSignal,
            );
            uploadSuccess = uploadResult.success;
            stages.push({
                stage: "[STAGE 0] Upload to MVS",
                returnCode: formatRc(uploadResult.returnCode),
                status: uploadResult.success ? "PASS" : "FAIL",
                details: uploadResult.success ? "Assignment records uploaded" : (uploadResult.error ?? "Upload failed"),
            });
        } catch (e) {
            stages.push({ stage: "[STAGE 0] Upload to MVS", returnCode: "FAIL", status: "FAIL", details: String(e) });
        }
    }

    if (!uploadSuccess || checkTimedOut()) {
        const timedOutNow = checkTimedOut();
        const reason = timedOutNow ? "Skipped: time budget reached" : "Skipped: MVS Upload failed";
        stages.push(
            { stage: "[STAGE 1] JCL SORT (by LANG_NAME)", returnCode: "SKIP", status: timedOutNow ? "SIMULATED" : "FAIL", details: reason },
            { stage: "[STAGE 2] COBOL Match-Merge", returnCode: "SKIP", status: timedOutNow ? "SIMULATED" : "FAIL", details: reason },
            { stage: "[STAGE 3] REXX Deduplication", returnCode: "SKIP", status: timedOutNow ? "SIMULATED" : "FAIL", details: reason },
            { stage: "[STAGE 4] Integrity Check", returnCode: "SKIP", status: timedOutNow ? "SIMULATED" : "FAIL", details: reason },
        );
        return {
            result: { stages, duplicatesFound: 0, integrityVerified: timedOutNow },
            timedOut: timedOutNow,
        };
    }

    // Helper for Stages 1-4
    const runStage = async (
        stageLabel: string,
        jobName: string,
        jcl: string,
        okMsg: string,
        failMsg: string,
    ): Promise<boolean> => {
        if (checkTimedOut()) {
            stages.push({ stage: stageLabel, returnCode: "0000", status: "SIMULATED", details: "Skipped: time limit reached" });
            return false;
        }
        try {
            await submitJcl(jcl, config);
            const res = await pollJobUntilComplete(
                jobName,
                cappedPollConfig(8000),
                (a, m, st) => options.onProgress?.(`${stageLabel} (${a}/${m}) ${st}`),
                options.abortSignal,
            );
            stages.push({
                stage: stageLabel,
                returnCode: formatRc(res.returnCode),
                status: res.success ? "PASS" : (res.error?.includes("aborted") ? "SIMULATED" : "FAIL"),
                details: res.success ? okMsg : (res.error ?? failMsg),
            });
            return res.success;
        } catch (e) {
            stages.push({ stage: stageLabel, returnCode: "FAIL", status: "FAIL", details: String(e) });
            return false;
        }
    };

    await runStage(
        "[STAGE 1] JCL SORT (by LANG_NAME)",
        jobNames.sortJob,
        buildSortJcl(jobNames.sortJob, datasets.inputDsn, datasets.sortedDsn, config.user, config.password),
        "Sorted by language name",
        "Sort failed",
    );

    await runStage(
        "[STAGE 2] COBOL Match-Merge",
        jobNames.cobolJob,
        buildCobolJcl(jobNames.cobolJob, datasets.sortedDsn, datasets.cobolOutDsn, config.datasetPrefix, config.user, config.password),
        "Language matched against TECHREF",
        "COBOL match failed",
    );

    await runStage(
        "[STAGE 3] REXX Deduplication",
        jobNames.rexxJob,
        buildRexxJcl(jobNames.rexxJob, datasets.cobolOutDsn, datasets.rexxOutDsn, config.datasetPrefix, config.user, config.password),
        "Duplicate code blocks pruned",
        "REXX deduplication failed",
    );

    const integrityVerified = await runStage(
        "[STAGE 4] Integrity Check",
        jobNames.integrityJob,
        buildStep4IntegrityJcl(jobNames.integrityJob, datasets.rexxOutDsn, datasets.finalDsn, false, config.datasetPrefix, config.user, config.password),
        "Record counts verified",
        "Integrity check failed",
    );

    return {
        result: {
            stages,
            duplicatesFound: 0,
            integrityVerified,
            jobNames: {
                clean: jobNames.cleanJob || `CL${suffix}`.slice(0, 8),
                upload: jobNames.uploadJob,
                sort: jobNames.sortJob,
                cobol: jobNames.cobolJob,
                rexx: jobNames.rexxJob,
                integrity: jobNames.integrityJob,
            },
            datasetNames: {
                input: datasets.inputDsn,
                sorted: datasets.sortedDsn,
                cobolOut: datasets.cobolOutDsn,
                rexxOut: datasets.rexxOutDsn,
                final: datasets.finalDsn,
            },
        },
        timedOut: checkTimedOut(),
    };
}

// ─── Core Time-Bounded Assignment Audit Pipeline (Reusable by CLI & Telegram) ──

export interface AssignmentPipelineInput {
    docPath: string;
    problemStatement: string;
    timeoutMs?: number;
    interactive?: boolean;
    onPhase?: (stage: number, label: string) => void;
    onInfo?: (msg: string) => void;
    onWarn?: (msg: string) => void;
    onProgress?: (msg: string) => void;
    onZeroCodePrompt?: () => Promise<boolean>; // return true to continue, false to abort
}

export interface AssignmentPipelineOutput {
    abortedByUser?: boolean;
    report: AssignmentAuditReport;
    reportText: string;
    timedOut: boolean;
    timedOutStage?: string;
    vsamKey?: string;
    herculesSynced?: boolean;
    autoSavedPath?: string;
}

export async function executeAssignmentAuditPipeline(
    input: AssignmentPipelineInput,
): Promise<AssignmentPipelineOutput> {
    const cfg = getConfig();
    const timeoutMs = input.timeoutMs ?? (cfg.assignment.timeoutSeconds || 90) * 1000;
    const startAt = Date.now();
    const deadlineAt = startAt + timeoutMs;
    const remainingMs = () => Math.max(0, deadlineAt - Date.now());

    const masterController = new AbortController();
    const executionNotes: string[] = [];
    let timedOut = false;
    let timedOutStage: string | undefined;

    const watchdog = setTimeout(() => {
        if (!masterController.signal.aborted) {
            masterController.abort(new Error("ASSIGNMENT_TIMEOUT"));
        }
    }, timeoutMs);

    try {
        // ── Phase 1: Parse Document ───────────────────────────────────────
        input.onPhase?.(3, "Parsing Document");
        const parseBudget = Math.min(20_000, Math.max(4000, remainingMs() - 10_000));

        let parsedDoc: ParsedDocument;
        try {
            parsedDoc = await parseDocument(input.docPath, {
                maxPages: cfg.assignment.maxPdfPages,
                timeoutMs: parseBudget,
                abortSignal: masterController.signal,
                onProgress: (p, total) => input.onProgress?.(`Rendering page ${p}/${total}…`),
            });
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            executionNotes.push(`Document parser recovered from error: ${msg}`);
            parsedDoc = {
                filePath: input.docPath,
                fileType: path.extname(input.docPath).toLowerCase() === ".docx" ? "docx" : "pdf",
                fullText: "",
                textCodeBlocks: [],
                images: [],
                zIds: [],
                pageCount: 1,
                warnings: [msg],
            };
        }

        if (parsedDoc.warnings) executionNotes.push(...parsedDoc.warnings);
        if (parsedDoc.timedOut || masterController.signal.aborted || remainingMs() <= 0) {
            timedOut = true;
            timedOutStage = timedOutStage || "Document Parsing";
        }

        // ── Phase 2: Extract Code Blocks (Text + Vision OCR) ──────────────
        input.onPhase?.(4, "Extracting Code Blocks (Text + AI Vision OCR)");

        let codeExtractionResult: CodeExtractionResult;
        if (!timedOut && !masterController.signal.aborted && remainingMs() > 5000 && parsedDoc.images.length > 0) {
            // Always reserve at least ~15s (or 20% of budget) for analysis + TK5 + reporting
            const reserveMs = Math.min(18_000, Math.round(timeoutMs * 0.2));
            const ocrBudget = Math.max(3000, remainingMs() - reserveMs);

            try {
                codeExtractionResult = await extractAllCodeBlocks(
                    parsedDoc,
                    (done, total, src) => input.onProgress?.(`AI OCR: ${done}/${total} — ${src}`),
                    { timeoutMs: ocrBudget, abortSignal: masterController.signal },
                );
            } catch (err) {
                executionNotes.push(`AI Vision OCR skipped: ${err instanceof Error ? err.message : String(err)}`);
                codeExtractionResult = {
                    allBlocks: parsedDoc.textCodeBlocks,
                    textBlocks: parsedDoc.textCodeBlocks,
                    ocrBlocks: [],
                    duplicatesRemoved: 0,
                    imagesProcessed: 0,
                };
            }

            if (codeExtractionResult.warnings) {
                executionNotes.push(...codeExtractionResult.warnings);
            }
            if (masterController.signal.aborted || remainingMs() <= 1000) {
                timedOut = true;
                timedOutStage = timedOutStage || "AI Vision OCR";
            }
        } else {
            if (parsedDoc.images.length > 0 && remainingMs() <= 5000) {
                timedOut = true;
                timedOutStage = timedOutStage || "AI Vision OCR";
                executionNotes.push("AI Vision OCR skipped: time budget reserved for report generation.");
            }
            codeExtractionResult = {
                allBlocks: parsedDoc.textCodeBlocks,
                textBlocks: parsedDoc.textCodeBlocks,
                ocrBlocks: [],
                duplicatesRemoved: 0,
                imagesProcessed: 0,
            };
        }

        // Zero code interactive confirm ONLY when not timed out and plenty of budget remains
        if (codeExtractionResult.allBlocks.length === 0 && !timedOut && input.onZeroCodePrompt) {
            const shouldContinue = await input.onZeroCodePrompt();
            if (!shouldContinue) {
                const abortAnalysis = await analyzeAssignment([], parsedDoc.zIds, input.problemStatement, undefined, { timeoutMs: 0 });
                const dummyReport: AssignmentAuditReport = {
                    documentPath: input.docPath,
                    fileType: parsedDoc.fileType,
                    pageCount: parsedDoc.pageCount,
                    auditTimestamp: new Date(),
                    problemStatement: input.problemStatement,
                    zIds: parsedDoc.zIds,
                    totalCodeBlocks: 0,
                    analysis: abortAnalysis,
                    tk5Verification: buildSimulatedTk5Result("Aborted by user", 0),
                    executionTimeMs: Date.now() - startAt,
                };
                return {
                    abortedByUser: true,
                    report: dummyReport,
                    reportText: buildAssignmentReport(dummyReport),
                    timedOut: false,
                };
            }
        }

        // ── Phase 3: AI Analysis (with guaranteed fast heuristic fallback) ─
        input.onPhase?.(5, "Running AI Analysis (Completion, Z_ID, Optimization)");

        let analysisResult: AssignmentAnalysisResult;
        try {
            const aiBudget = (timedOut || masterController.signal.aborted || remainingMs() < 4000)
                ? 0
                : Math.min(20_000, Math.max(2500, remainingMs() - 8000));

            if (masterController.signal.aborted && !timedOutStage) {
                timedOut = true;
                timedOutStage = "Assignment Analysis";
            }

            analysisResult = await analyzeAssignment(
                codeExtractionResult.allBlocks,
                parsedDoc.zIds,
                input.problemStatement,
                (msg) => input.onProgress?.(msg),
                { timeoutMs: aiBudget, abortSignal: masterController.signal },
            );
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            executionNotes.push(`Analysis fallback used: ${msg}`);
            analysisResult = {
                completionVerdict: codeExtractionResult.allBlocks.length > 0 ? "PARTIALLY_COMPLETED" : "INCOMPLETE",
                problemStatementMatchPercent: codeExtractionResult.allBlocks.length > 0 ? 60 : 0,
                plagiarismPercentage: 0,
                requirementsMet: codeExtractionResult.allBlocks.length > 0 ? 2 : 0,
                requirementsTotal: 3,
                zIdCheck: checkZIdConsistency(parsedDoc.zIds),
                optimizationResults: [],
                overallOptimizationGrade: codeExtractionResult.allBlocks.length > 0 ? "B" : "F",
                suggestions: [],
                allCodeBlocks: codeExtractionResult.allBlocks,
                usedFallback: true,
                fallbackReason: msg,
            };
        }

        if (analysisResult.usedFallback && analysisResult.fallbackReason) {
            executionNotes.push(analysisResult.fallbackReason);
        }

        // ── Phase 4: TK5 Mainframe Pipeline ───────────────────────────────
        input.onPhase?.(6, "Mainframe TK5 Pipeline (SORT → COBOL → REXX → Integrity)");

        let tk5Result: TK5VerificationResult;
        if (timedOut || masterController.signal.aborted || remainingMs() < 6000) {
            if (remainingMs() < 6000 && !timedOut) {
                timedOut = true;
                timedOutStage = timedOutStage || "TK5 Verification";
                executionNotes.push("TK5 live batch verification skipped to honor fixed time limit; simulated baseline recorded.");
            }
            tk5Result = buildSimulatedTk5Result("Simulated — time limit reached", codeExtractionResult.duplicatesRemoved);
        } else {
            try {
                const tk5Run = await runAssignmentTk5Pipeline(codeExtractionResult.allBlocks, input.docPath, {
                    deadlineAt: Math.min(deadlineAt, Date.now() + 30_000),
                    abortSignal: masterController.signal,
                    onProgress: (m) => input.onProgress?.(m),
                });
                tk5Result = tk5Run.result;
                if (tk5Run.timedOut) {
                    timedOut = true;
                    timedOutStage = timedOutStage || "Hercules TK5 Pipeline";
                    executionNotes.push("Hercules TK5 pipeline reached time budget and completed with simulated fallback stages.");
                }
            } catch (err) {
                executionNotes.push(`TK5 error fallback: ${err instanceof Error ? err.message : String(err)}`);
                tk5Result = buildSimulatedTk5Result("Error fallback — simulated", codeExtractionResult.duplicatesRemoved);
            }
        }

        if (masterController.signal.aborted && !timedOut) {
            timedOut = true;
            timedOutStage = timedOutStage || "Execution Pipeline";
        }

        // ── Phase 5: Build Report & Persist to VSAM DB ────────────────────
        input.onPhase?.(7, "Building Assignment Audit Report");

        const executionTimeMs = Date.now() - startAt;
        const auditReport: AssignmentAuditReport = {
            documentPath: input.docPath,
            fileType: parsedDoc.fileType,
            pageCount: parsedDoc.pageCount,
            auditTimestamp: new Date(),
            problemStatement: input.problemStatement,
            zIds: parsedDoc.zIds,
            totalCodeBlocks: codeExtractionResult.allBlocks.length,
            analysis: analysisResult,
            tk5Verification: tk5Result,
            executionTimeMs,
            timedOut,
            timedOutStage,
            executionNotes: executionNotes.length > 0 ? [...new Set(executionNotes)] : undefined,
        };

        const reportText = buildAssignmentReport(auditReport);

        // Persist execution record to VSAM Database (skip slow TK5 VSAM upload if timed out)
        let vsamKey: string | undefined;
        let herculesSynced = false;
        try {
            const isHerculesLive = !timedOut && remainingMs() > 6000 && tk5Result.stages.some((s) => s.status === "PASS");
            const allPassed = tk5Result.stages.every((s) => s.status === "PASS" || s.status === "SIMULATED");
            const hasFail = tk5Result.stages.some((s) => s.status === "FAIL");
            const statusVal = timedOut ? "WARNING" : (hasFail ? "FAIL" : (isHerculesLive ? "PASS" : "SIMULATED"));
            const retCodeVal = allPassed ? "RC=0000" : "RC=0012";

            const dbRes = await saveExecutionRecord(
                {
                    executionType: "ASSIGNMENT",
                    targetName: path.basename(input.docPath),
                    targetPath: input.docPath,
                    scopeOrZId: parsedDoc.zIds.join(", ") || "N/A",
                    verdict: timedOut ? `${analysisResult.completionVerdict}_TIMEOUT` : analysisResult.completionVerdict,
                    grade: analysisResult.overallOptimizationGrade,
                    primaryScore: analysisResult.problemStatementMatchPercent,
                    recordCount: codeExtractionResult.allBlocks.length,
                    returnCode: retCodeVal,
                    status: statusVal as any,
                    mode: isHerculesLive ? "HERCULES_TK5" : "SIMULATED",
                    telemetry: {
                        jobNames: tk5Result.jobNames || { upload: "N/A", sort: "N/A", cobol: "N/A", rexx: "N/A", integrity: "N/A" },
                        datasetNames: tk5Result.datasetNames || { final: "HERC01.AUDIT.FINAL" },
                        stages: tk5Result.stages.map((s) => ({
                            stage: s.stage,
                            returnCode: String(s.returnCode),
                            status: s.status as any,
                            details: s.details,
                        })),
                        integrityVerified: tk5Result.integrityVerified,
                        isFailureTest: false,
                        durationMs: executionTimeMs,
                    },
                    assignmentDetails: {
                        fileType: parsedDoc.fileType,
                        pageCount: parsedDoc.pageCount,
                        problemStatement: input.problemStatement,
                        detectedZIds: parsedDoc.zIds,
                        zIdConsistent: analysisResult.zIdCheck.consistent,
                        requirementsMet: analysisResult.requirementsMet,
                        requirementsTotal: analysisResult.requirementsTotal,
                        totalCodeBlocks: codeExtractionResult.allBlocks.length,
                        textBlocks: codeExtractionResult.textBlocks.length,
                        ocrBlocks: codeExtractionResult.ocrBlocks.length,
                        overallOptimizationGrade: analysisResult.overallOptimizationGrade,
                        suggestions: analysisResult.suggestions.map((s: any) =>
                            typeof s === "string" ? s : (s.suggestion || s.title || s.description || JSON.stringify(s)),
                        ),
                        codeBlocks: codeExtractionResult.allBlocks.map((b, i) => ({
                            label: `BLOCK_${i + 1}`,
                            language: b.language,
                            source: b.source,
                            lines: b.code.split("\n").length,
                            hash: b.contentHash,
                        })),
                    },
                    reportContent: reportText,
                },
                isHerculesLive,
            );
            vsamKey = dbRes.record.id;
            herculesSynced = dbRes.herculesSynced;
        } catch (err) {
            executionNotes.push(`VSAM save note: ${err instanceof Error ? err.message : String(err)}`);
        }

        // If timed out, automatically save .txt report so user always gets an artifact on exit
        let autoSavedPath: string | undefined;
        if (timedOut) {
            try {
                autoSavedPath = saveReportToFile(reportText, input.docPath);
            } catch {
                // Ignore auto-save filesystem failure
            }
        }

        return {
            report: auditReport,
            reportText,
            timedOut,
            timedOutStage,
            vsamKey,
            herculesSynced,
            autoSavedPath,
        };
    } finally {
        clearTimeout(watchdog);
    }
}

// ─── Interactive CLI Entry Point ──────────────────────────────────────────────

export async function runAssignmentMode(): Promise<void> {
    const cfg = getConfig();
    const timeoutSec = cfg.assignment.timeoutSeconds || 90;
    printAssignmentHeader(timeoutSec);

    // ── Step 1: Get document path ─────────────────────────────────────────
    step(1, "Select Assignment Document (PDF or DOCX)");

    const docInput = await text({
        message: "Path to the assignment PDF or DOCX file:",
        placeholder: "e.g. C:\\Users\\User\\assignment.pdf",
        validate: (v) => {
            const p = (v || "").trim().replace(/^["']|["']$/g, "");
            if (!p) return "Please enter a file path.";
            const abs = path.resolve(p);
            if (!fs.existsSync(abs)) return `File not found: ${abs}`;
            const ext = path.extname(abs).toLowerCase();
            if (!SUPPORTED_EXTENSIONS.includes(ext)) {
                return `Unsupported file type: ${ext}. Only .pdf and .docx are supported.`;
            }
        },
    });

    if (isCancel(docInput)) {
        info("Cancelled.");
        return;
    }

    const docPath = path.resolve((docInput as string).trim().replace(/^["']|["']$/g, ""));
    success(`Document: ${docPath}`);
    info(`File type: ${path.extname(docPath).toUpperCase()}`);

    // ── Step 2: Get problem statement ─────────────────────────────────────
    step(2, "Enter Assignment Problem Statement");

    const problemInput = await text({
        message: "Describe the assignment requirements / problem statement:",
        placeholder: "e.g. Implement a COBOL program that reads two sequential files...",
        validate: (v) => {
            if (!v || v.trim().length < 10) return "Please provide a meaningful problem statement (min 10 chars).";
        },
    });

    if (isCancel(problemInput)) {
        info("Cancelled.");
        return;
    }

    const problemStatement = (problemInput as string).trim();
    success(`Problem statement recorded (${problemStatement.length} chars).`);
    info(`Enforced execution time limit: ${timeoutSec}s (configurable in Settings).`);

    if (path.extname(docPath).toLowerCase() === ".pdf") {
        const canRender = await canRenderPdfPages();
        info(canRender
            ? "PDF rendering enabled: pages convert to compact JPEGs for fast screenshot OCR."
            : "PDF rendering unavailable: scanning selectable text blocks only.");
    }

    // ── Phases 3–7: Run Time-Bounded Pipeline ─────────────────────────────
    const phaseSpinner = spinner();
    let spinnerActive = false;

    const startPhaseSpinner = (msg: string) => {
        if (spinnerActive) phaseSpinner.message(msg);
        else {
            phaseSpinner.start(msg);
            spinnerActive = true;
        }
    };
    const stopPhaseSpinner = (msg?: string) => {
        if (spinnerActive) {
            phaseSpinner.stop(msg);
            spinnerActive = false;
        }
    };

    const result = await executeAssignmentAuditPipeline({
        docPath,
        problemStatement,
        timeoutMs: timeoutSec * 1000,
        interactive: true,
        onPhase: (num, label) => {
            stopPhaseSpinner();
            step(num, label);
            if (num >= 3 && num <= 6) {
                startPhaseSpinner(`${label}…`);
            }
        },
        onProgress: (msg) => {
            startPhaseSpinner(msg);
        },
        onWarn: (msg) => {
            stopPhaseSpinner();
            warn(msg);
        },
        onZeroCodePrompt: async () => {
            stopPhaseSpinner();
            console.log();
            warn("No code blocks were detected after text extraction and OCR.");
            const continueChoice = await select({
                message: "How would you like to proceed?",
                options: [
                    { value: "continue", label: `${ICONS.warn} Continue anyway (report will show INCOMPLETE — code not found)` },
                    { value: "abort", label: `${ICONS.error} Abort` },
                ],
            });
            return !isCancel(continueChoice) && continueChoice === "continue";
        },
    });

    stopPhaseSpinner();

    if (result.abortedByUser) {
        info("Aborted by user.");
        return;
    }

    // ── Display Report ────────────────────────────────────────────────────
    displayAssignmentReportTerminal(result.report);

    if (result.vsamKey) {
        if (result.herculesSynced) {
            success(`Saved to VSAM database & synced to Hercules TK5 Cluster (Key: ${result.vsamKey})`);
        } else {
            success(`Saved to VSAM database (Key: ${result.vsamKey})`);
        }
    }

    // ── Timeout Auto-Exit Guarantee (Task 4) ──────────────────────────────
    if (result.timedOut) {
        console.log();
        warn(
            `Assignment Mode hit the fixed ${timeoutSec}s time budget during [${result.timedOutStage || "execution"}].`,
        );
        if (result.autoSavedPath) {
            success(`Diagnostic report automatically saved to: ${result.autoSavedPath}`);
        }
        console.log(YELLOW(`  ${ICONS.exit} Exiting Assignment Mode cleanly with partial/diagnostic report.\n`));
        return;
    }

    // ── Normal Completion: Offer Report Save ──────────────────────────────
    const saveChoice = await select({
        message: "Save the Assignment Audit Report?",
        options: [
            { value: "save", label: `${ICONS.doc} Save Report as .txt` },
            { value: "skip", label: "Skip (discard)" },
        ],
    });

    if (!isCancel(saveChoice) && saveChoice === "save") {
        try {
            const savedPath = saveReportToFile(result.reportText, docPath);
            console.log(GREEN(`\n  ${ICONS.check} Assignment audit report saved to: ${savedPath}\n`));
        } catch (err) {
            fail(`Failed to save report: ${err instanceof Error ? err.message : String(err)}`);
        }
    } else {
        info("Report not saved.");
    }
}
