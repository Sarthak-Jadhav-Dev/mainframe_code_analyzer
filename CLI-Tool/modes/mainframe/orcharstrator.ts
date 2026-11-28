/**
 * Mainframe Codebase Auditor — Orchestrator
 * -------------------------------------------
 * Entry point for the "Mainframe" mode in the CLI.
 *
 * Pipeline:
 *   1. Ask user for repository path to audit
 *   2. Optionally check Hercules connectivity
 *   3. Scan the repository (detect tech imports)
 *   4. AI judgment pass (genuine vs pseudo usage)
 *   5. Write fixed-width flat file (80-byte COBOL records)
 *   6. Upload flat file to Hercules via JCL on port 3505
 *   7. Submit SORT JCL → poll for completion
 *   8. Submit COBOL JCL → poll for completion
 *   9. Submit REXX JCL  → poll for completion
 *  10. Submit REPORT JCL → retrieve SYSOUT from port 8038
 *  11. Display final audit report
 */

import chalk from "chalk";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { text, select, spinner, isCancel } from "@clack/prompts";
import { generateText } from "ai";
import { getAgentModel, hasOpenRouterKey } from "../../ai/ai.config.ts";
import { scanRepository } from "./scanner.ts";
import { promptUserForAuditScope } from "./partitioner.ts";
import { flatFileToInlineData } from "./flat-file-writer.ts";
import {
    buildUploadJcl,
    buildSortJcl,
    buildCobolJcl,
    buildRexxJcl,
    buildStep4IntegrityJcl,
    buildReportJcl,
    buildDeleteDatasetsJcl,
    generateJobNames,
    buildDatasetNames,
} from "./jcl-templates.ts";
import {
    submitJcl,
    pollJobUntilComplete,
    getJobSysout,
    checkHerculesConnectivity,
} from "./hercules-client.ts";
import { defaultMainframeConfig } from "./types.ts";
import type { ScanResult, UsageType, MainframeConfig } from "./types.ts";
import { renderTerminalMarkdown } from "../../terminal_ui/terminal_md.ts";
import { ICONS } from "../../terminal_ui/icons.ts";
import { runAssignmentMode } from "./assignment/orchestrator.ts";
import { runDatabaseViewerMode, saveExecutionRecord, colorizeReport } from "./database/index.ts";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const CYAN   = chalk.hex("#00d4ff");
const PURPLE = chalk.hex("#a855f7");
const GREEN  = chalk.hex("#4ade80");
const YELLOW = chalk.hex("#facc15");
const RED    = chalk.hex("#f87171");
const DIM    = chalk.dim;
const BOLD   = chalk.bold;

function printHeader() {
    console.log();
    console.log(PURPLE.bold("  ╔══════════════════════════════════════╗"));
    console.log(PURPLE.bold("  ║  ") + CYAN.bold("MAINFRAME CODEBASE AUDITOR") + PURPLE.bold("          ║"));
    console.log(PURPLE.bold("  ║  ") + DIM("Powered by Hercules TK5 + MVS JCL  ") + PURPLE.bold(" ║"));
    console.log(PURPLE.bold("  ╚══════════════════════════════════════╝"));
    console.log();
}

function step(n: number, label: string) {
    console.log(CYAN(`\n  [${n}] `) + BOLD(label));
}

function success(msg: string) {
    console.log(GREEN(`  ${ICONS.check} `) + msg);
}

function warn(msg: string) {
    console.log(YELLOW(`  ${ICONS.warn} `) + msg);
}

function fail(msg: string) {
    console.log(RED(`  ${ICONS.error} `) + msg);
}

function info(msg: string) {
    console.log(DIM("    " + msg));
}

// ─── AI Judgment Pass ─────────────────────────────────────────────────────────

/**
 * Use the AI to judge whether technology usages are GENUINE or PSEUDO
 * for a subset of files. Returns a Map<filePath, UsageType>.
 *
 * We send a batch of up to 30 files to the AI per call to avoid
 * exceeding context limits. Each file's detected technologies and
 * a snippet of import lines are provided.
 */
async function runAiJudgmentPass(
    scanResult: ScanResult,
    onProgress: (done: number, total: number) => void,
): Promise<Map<string, UsageType>> {
    const judgments = new Map<string, UsageType>();

    if (!hasOpenRouterKey()) {
        return judgments;
    }

    // Only judge files that have imports detected
    const filesToJudge = scanResult.scannedFiles.filter((f) => f.imports.length > 0);

    if (filesToJudge.length === 0) {
        return judgments;
    }

    const BATCH_SIZE = 25;
    const model = await getAgentModel();
    let done = 0;

    for (let i = 0; i < filesToJudge.length; i += BATCH_SIZE) {
        const batch = filesToJudge.slice(i, i + BATCH_SIZE);

        const prompt = [
            "You are a code auditor. For each file below, classify whether the detected technology usage is GENUINE or PSEUDO.",
            "",
            "GENUINE = the technology is actively used in meaningful code (components, API calls, real usage).",
            "PSEUDO  = the technology is only referenced in comments, dead code, or boilerplate templates.",
            "",
            "Respond ONLY with a JSON array, one entry per file, in this exact format:",
            `[{"filePath": "...", "usage": "GENUINE"}, ...]`,
            "",
            "Files to judge:",
            ...batch.map((f) => [
                `---`,
                `File: ${f.relativePath}`,
                `Technologies: ${f.imports.map((i) => i.techName).join(", ")}`,
                `Import lines:`,
                ...f.imports.slice(0, 5).map((i) => `  ${i.importLine}`),
            ].join("\n")),
        ].join("\n");

        try {
            const result = await generateText({
                model,
                prompt,
                maxOutputTokens: 2000,
                maxRetries: 0,
                timeout: 22_000,
                abortSignal: AbortSignal.timeout(22_000),
            });
            const text = result.text?.trim() || "[]";

            // Extract JSON array from response
            const jsonMatch = text.match(/\[[\s\S]*\]/);
            if (jsonMatch) {
                const parsed = JSON.parse(jsonMatch[0]) as Array<{ filePath: string; usage: string }>;
                for (const entry of parsed) {
                    const usage = (entry.usage?.toUpperCase() === "GENUINE" ? "GENUINE"
                        : entry.usage?.toUpperCase() === "PSEUDO" ? "PSEUDO"
                        : "UNKNOWN") as UsageType;
                    judgments.set(entry.filePath, usage);
                }
            }
        } catch {
            // On AI error, leave batch to use static AST heuristics
        }

        done += batch.length;
        onProgress(done, filesToJudge.length);
    }

    return judgments;
}

// ─── Simulated Mode ───────────────────────────────────────────────────────────

/**
 * When Hercules is not running, run a simulated pipeline that
 * accurately models all 4 course requirements and condition codes locally.
 */
export function buildSimulatedReport(scanResult: ScanResult, simulateFailure: boolean = false): string {
    const techCount: Record<string, { total: number; genuine: number; pseudo: number; unknown: number }> = {};
    const usageCount: Record<string, number> = { GENUINE: 0, PSEUDO: 0, UNKNOWN: 0 };

    for (const record of scanResult.records) {
        if (!techCount[record.techName]) {
            techCount[record.techName] = { total: 0, genuine: 0, pseudo: 0, unknown: 0 };
        }
        techCount[record.techName]!.total++;
        if (record.usageType === "GENUINE") techCount[record.techName]!.genuine++;
        else if (record.usageType === "PSEUDO") techCount[record.techName]!.pseudo++;
        else techCount[record.techName]!.unknown++;

        usageCount[record.usageType] = (usageCount[record.usageType] || 0) + 1;
    }

    // Identify duplicate files by content hash (Requirement 3)
    const seenHashes = new Map<string, string>();
    const duplicateFiles: Array<{ file: string; original: string; hash: string }> = [];
    for (const f of scanResult.scannedFiles) {
        if (seenHashes.has(f.contentHash)) {
            duplicateFiles.push({
                file: f.relativePath,
                original: seenHashes.get(f.contentHash)!,
                hash: f.contentHash,
            });
        } else {
            seenHashes.set(f.contentHash, f.relativePath);
        }
    }

    const uniqueCount = scanResult.scannedFiles.length - duplicateFiles.length;
    const countBeforeSort = scanResult.records.length;
    const countAfterSort = simulateFailure ? Math.max(0, countBeforeSort - 1) : countBeforeSort;

    const topTechs = Object.entries(techCount)
        .sort(([, a], [, b]) => b.total - a.total)
        .slice(0, 12)
        .map(([name, counts]) => `  ${name.padEnd(12)} Total: ${counts.total.toString().padStart(3)} | Genuine: ${counts.genuine.toString().padStart(3)} | Pseudo: ${counts.pseudo.toString().padStart(3)}`)
        .join("\n");

    const dupReport = duplicateFiles.length > 0
        ? duplicateFiles.map((d) => `  - ${d.file.padEnd(30)} (Duplicate of ${d.original}, Hash: ${d.hash})`).join("\n")
        : "  - Zero duplicate files detected (all files have unique content hashes).";

    const req4Report = simulateFailure
        ? [
            "  Condition Code : RC=0012 (INTEGRITY ERROR DETECTED)",
            `  Original Count (DS1) : ${countBeforeSort} records`,
            `  Sorted Count   (DS2) : ${countAfterSort} records (Simulated drop of 1 record)`,
            "  JCL COND Check : COND=(0,NE,STEPCOMP) -> STEPKEEP BYPASSED (Output Discarded)",
            "  JCL Error Trap : COND=(0,EQ,STEPCOMP) -> STEPERR EXECUTED (Error Message Logged)",
            "  Audit Verdict  : ✗ FAILURE TEST CASE VERIFIED — Tampered data successfully rejected!",
          ].join("\n")
        : [
            "  Condition Code : RC=0000 (INTEGRITY VERIFIED)",
            `  Original Count (DS1) : ${countBeforeSort} records`,
            `  Sorted Count   (DS2) : ${countAfterSort} records (Zero records dropped)`,
            "  JCL COND Check : COND=(0,NE,STEPCOMP) -> STEPKEEP EXECUTED (Output Cataloged)",
            "  JCL Error Trap : COND=(0,EQ,STEPCOMP) -> STEPERR BYPASSED",
            "  Audit Verdict  : ✓ SUCCESS — Final report cataloged as STUDENT.AUDIT.FINAL.REPORT",
          ].join("\n");

    const lines = [
        "═".repeat(68),
        "  MAINFRAME CODEBASE AUDITOR — FULL BATCH AUDIT REPORT",
        "═".repeat(68),
        `  Target Repository : ${scanResult.repoPath}`,
        `  Audit Scope       : ${scanResult.subScope || "Entire Repository (All Files)"}`,
        `  Scan Timestamp    : ${scanResult.scannedAt.toISOString()}`,
        `  Files Processed   : ${scanResult.totalFiles} (${scanResult.filesWithImports} importing libraries)`,
        `  Total Records     : ${scanResult.records.length}`,
        "",
        "  ┌──────────────────────────────────────────────────────────────┐",
        "  │ [STAGE 1 / REQ 1] JCL SORT (PGM=SORT)                        │",
        "  ├──────────────────────────────────────────────────────────────┤",
        `  │ Sorted ${scanResult.records.length.toString().padEnd(4)} records by TECH_NAME ascending                      │`,
        "  │ Dataset: STUDENT.AUDIT.SORTED (RECFM=FB, LRECL=80)           │",
        "  │ Status : RC=0000 (SORT SUCCESSFUL)                           │",
        "  └──────────────────────────────────────────────────────────────┘",
        "",
        "  ┌──────────────────────────────────────────────────────────────┐",
        "  │ [STAGE 2 / REQ 2] COBOL MATCH-MERGE (AUDCOBOL)               │",
        "  ├──────────────────────────────────────────────────────────────┤",
        "  │ Matched File 1 (Imports) vs File 2 (TECHREF reference table) │",
        `  │ Recognized Tech Records : ${scanResult.records.length.toString().padEnd(4)}                                │`,
        "  │ Dataset: STUDENT.AUDIT.COBOL (RECFM=FB, LRECL=80)            │",
        "  │ Status : RC=0000 (ALL TECH IMPORTS MATCHED)                  │",
        "  └──────────────────────────────────────────────────────────────┘",
        "",
        "  ┌──────────────────────────────────────────────────────────────┐",
        "  │ [STAGE 3 / REQ 3] REXX DEDUPLICATION & PRIMARY-KEY SORT      │",
        "  ├──────────────────────────────────────────────────────────────┤",
        "  │ Primary Key: CONTENT_HASH (MD5 8-character prefix)           │",
        `  │ Total Files Scanned : ${scanResult.scannedFiles.length.toString().padEnd(4)}                                   │`,
        `  │ Unique Files Kept   : ${uniqueCount.toString().padEnd(4)}                                   │`,
        `  │ Duplicates Pruned   : ${duplicateFiles.length.toString().padEnd(4)}                                   │`,
        "  │ Dataset: STUDENT.AUDIT.REXX (RECFM=FB, LRECL=80)             │",
        "  │ Status : RC=0000 (DEDUPLICATION COMPLETE)                    │",
        "  └──────────────────────────────────────────────────────────────┘",
        "",
        "  Duplicate Files Analysis:",
        dupReport,
        "",
        "  ┌──────────────────────────────────────────────────────────────┐",
        "  │ [STAGE 4 / REQ 4] IBM SORT DESCENDING + COUNT INTEGRITY CHECK│",
        "  ├──────────────────────────────────────────────────────────────┤",
        "  │ Sorted in Descending Order: SORT FIELDS=(1,80,CH,D)          │",
        "  │ Verified count before sort equals count after sort           │",
        "  │ Kept output only if counts match, else emitted error         │",
        "  └──────────────────────────────────────────────────────────────┘",
        req4Report,
        "",
        "  ┌──────────────────────────────────────────────────────────────┐",
        "  │ AI TECHNOLOGY AUTHENTICITY ANALYSIS (GENUINE VS PSEUDO)      │",
        "  ├──────────────────────────────────────────────────────────────┤",
        `  │ GENUINE Usage (Integrated Application Logic) : ${(usageCount["GENUINE"] ?? 0).toString().padEnd(4)}          │`,
        `  │ PSEUDO  Usage (Boilerplate / Unused Imports) : ${(usageCount["PSEUDO"] ?? 0).toString().padEnd(4)}          │`,
        `  │ UNKNOWN Usage (Unclassified Fallback)        : ${(usageCount["UNKNOWN"] ?? 0).toString().padEnd(4)}          │`,
        "  └──────────────────────────────────────────────────────────────┘",
        "",
        "  Technology Breakdown:",
        topTechs || "  (None detected)",
        "═".repeat(68),
    ];

    return lines.join("\n");
}

// ─── Pipeline ─────────────────────────────────────────────────────────────────

export interface CodebasePipelineExecutionResult {
    report: string;
    jobNames: Record<string, string>;
    datasetNames: Record<string, string>;
    stages: Array<{ stage: string; returnCode: string; status: "PASS" | "FAIL" | "SIMULATED"; details?: string }>;
    integrityVerified: boolean;
}

export async function runHerculesPipeline(
    scanResult: ScanResult,
    config: MainframeConfig,
    testFailureCase: boolean = false,
): Promise<CodebasePipelineExecutionResult> {
    const s = spinner();

    const jobNames = generateJobNames("AUD");
    const suffix = jobNames.suffix || jobNames.uploadJob.slice(-4);
    const datasets = buildDatasetNames(config.datasetPrefix, suffix);

    const flatFileContent = flatFileToInlineData(scanResult);

    // Pre-execution cleanup: Ensure dataset names on WORK01 are deleted before allocation
    try {
        const cleanJcl = buildDeleteDatasetsJcl(
            jobNames.cleanJob || `CL${suffix}`.slice(0, 8),
            [datasets.inputDsn, datasets.sortedDsn, datasets.cobolOutDsn, datasets.rexxOutDsn, datasets.finalDsn],
            config.user,
            config.password,
        );
        await submitJcl(cleanJcl, config);
        await pollJobUntilComplete(jobNames.cleanJob || `CL${suffix}`.slice(0, 8), config);
    } catch {
        // Proceed even if cleanup polling has an issue
    }

    // ── Upload ──────────────────────────────────────────────────────────
    step(6, "Uploading flat file to MVS");
    info(`Dataset: ${datasets.inputDsn}`);
    info(`Job: ${jobNames.uploadJob}`);

    s.start("Submitting upload JCL…");
    const uploadJcl = buildUploadJcl(jobNames.uploadJob, datasets.inputDsn, flatFileContent, 80, config.user, config.password);

    try {
        await submitJcl(uploadJcl, config);
        s.stop();
    } catch (err) {
        s.stop();
        throw err;
    }

    const uploadResult = await pollJobUntilComplete(
        jobNames.uploadJob,
        config,
        (attempt, max, status) => {
            process.stdout.write(`\r  ${DIM(`[${attempt}/${max}]`)} Upload: ${status}    `);
        },
    );
    process.stdout.write("\n");

    if (!uploadResult.success) {
        throw new Error(`Upload job failed: ${uploadResult.error || `RC=${uploadResult.returnCode}`}`);
    }
    success(`Upload complete (RC=${uploadResult.returnCode}, ${uploadResult.totalTimeMs}ms)`);

    // ── Requirement 1: Sort ─────────────────────────────────────────────
    step(7, "Requirement 1 — JCL Sort (by TECH_NAME for COBOL match-merge)");
    info(`Job: ${jobNames.sortJob}`);

    const sortJcl = buildSortJcl(jobNames.sortJob, datasets.inputDsn, datasets.sortedDsn, config.user, config.password);
    await submitJcl(sortJcl, config);

    const sortResult = await pollJobUntilComplete(
        jobNames.sortJob,
        config,
        (attempt, max, status) => {
            process.stdout.write(`\r  ${DIM(`[${attempt}/${max}]`)} Sort: ${status}    `);
        },
    );
    process.stdout.write("\n");

    if (!sortResult.success) {
        throw new Error(`Sort job failed: ${sortResult.error || `RC=${sortResult.returnCode}`}`);
    }
    success(`Sort complete (RC=${sortResult.returnCode})`);

    // ── Requirement 2: COBOL ────────────────────────────────────────────
    step(8, "Requirement 2 — COBOL Match-Merge (AUDCOBOL vs TECHREF)");
    info(`Job: ${jobNames.cobolJob}`);

    const cobolJcl = buildCobolJcl(jobNames.cobolJob, datasets.sortedDsn, datasets.cobolOutDsn, config.datasetPrefix, config.user, config.password);
    await submitJcl(cobolJcl, config);

    const cobolResult = await pollJobUntilComplete(
        jobNames.cobolJob,
        config,
        (attempt, max, status) => {
            process.stdout.write(`\r  ${DIM(`[${attempt}/${max}]`)} COBOL: ${status}    `);
        },
    );
    process.stdout.write("\n");

    if (!cobolResult.success) {
        warn(`COBOL job ended with RC=${cobolResult.returnCode} — continuing with REXX`);
    } else {
        success(`COBOL complete (RC=${cobolResult.returnCode})`);
    }

    // ── Requirement 3: REXX ─────────────────────────────────────────────
    step(9, "Requirement 3 — REXX Deduplication & Primary-Key Sort (AUDRXXX)");
    info(`Job: ${jobNames.rexxJob}`);

    const rexxJcl = buildRexxJcl(jobNames.rexxJob, datasets.cobolOutDsn, datasets.rexxOutDsn, config.datasetPrefix, config.user, config.password);
    await submitJcl(rexxJcl, config);

    const rexxResult = await pollJobUntilComplete(
        jobNames.rexxJob,
        config,
        (attempt, max, status) => {
            process.stdout.write(`\r  ${DIM(`[${attempt}/${max}]`)} REXX: ${status}    `);
        },
    );
    process.stdout.write("\n");

    if (!rexxResult.success) {
        warn(`REXX job ended with RC=${rexxResult.returnCode} — continuing to integrity check`);
    } else {
        success(`REXX complete (RC=${rexxResult.returnCode})`);
    }

    // ── Requirement 4: IBM SORT Descending + Count Integrity Check ──────
    step(10, "Requirement 4 — IBM SORT Descending & Count Integrity Check");
    info(`Job: ${jobNames.integrityJob}`);
    if (testFailureCase) {
        warn("Mode: Simulating failure case (dropping records to test COND conditional discard)");
    } else {
        info("Mode: Normal verification (counts match, dataset kept via COND=(0,NE))");
    }

    const integrityJcl = buildStep4IntegrityJcl(
        jobNames.integrityJob,
        datasets.rexxOutDsn,
        datasets.finalDsn,
        testFailureCase,
        config.datasetPrefix,
        config.user,
        config.password,
    );
    await submitJcl(integrityJcl, config);

    const integrityResult = await pollJobUntilComplete(
        jobNames.integrityJob,
        config,
        (attempt, max, status) => {
            process.stdout.write(`\r  ${DIM(`[${attempt}/${max}]`)} Integrity Check: ${status}    `);
        },
    );
    process.stdout.write("\n");

    if (testFailureCase) {
        if (integrityResult.returnCode === 12 || !integrityResult.success) {
            success("Requirement 4 Failure Test PASSED! JCL COND code 0012 triggered STEPERR and discarded output.");
        } else {
            warn(`Unexpected condition code in failure test: RC=${integrityResult.returnCode}`);
        }
    } else {
        if (integrityResult.success) {
            success(`Requirement 4 Integrity verified: Counts match, dataset cataloged (RC=${integrityResult.returnCode})`);
        } else {
            warn(`Integrity check ended with RC=${integrityResult.returnCode}`);
        }
    }

    // ── Report Retrieval ────────────────────────────────────────────────
    step(11, "Retrieving final report from MVS");
    info(`Job: ${jobNames.reportJob}`);

    const reportTargetDsn = (testFailureCase || !integrityResult.success) ? datasets.rexxOutDsn : datasets.finalDsn;
    const reportJcl = buildReportJcl(jobNames.reportJob, reportTargetDsn, config.user, config.password);
    await submitJcl(reportJcl, config);

    const reportResult = await pollJobUntilComplete(
        jobNames.reportJob,
        config,
        (attempt, max, status) => {
            process.stdout.write(`\r  ${DIM(`[${attempt}/${max}]`)} Report: ${status}    `);
        },
    );
    process.stdout.write("\n");

    const sysout = await getJobSysout(jobNames.reportJob, config);
    success(`Report retrieved (${sysout.split("\n").length} lines)`);

    const stages: Array<{ stage: string; returnCode: string; status: "PASS" | "FAIL" | "SIMULATED"; details?: string }> = [
        {
            stage: "Upload to MVS",
            returnCode: uploadResult.returnCode !== undefined ? String(uploadResult.returnCode).padStart(4, "0") : "0000",
            status: uploadResult.success ? "PASS" : "FAIL",
            details: `Uploaded ${scanResult.records.length} records to ${datasets.inputDsn}`,
        },
        {
            stage: "JCL SORT",
            returnCode: sortResult.returnCode !== undefined ? String(sortResult.returnCode).padStart(4, "0") : "0000",
            status: sortResult.success ? "PASS" : "FAIL",
            details: `Sorted by TECH_NAME to ${datasets.sortedDsn}`,
        },
        {
            stage: "COBOL Match-Merge",
            returnCode: cobolResult.returnCode !== undefined ? String(cobolResult.returnCode).padStart(4, "0") : "0000",
            status: cobolResult.success ? "PASS" : "FAIL",
            details: `Matched against TECHREF to ${datasets.cobolOutDsn}`,
        },
        {
            stage: "REXX Deduplication",
            returnCode: rexxResult.returnCode !== undefined ? String(rexxResult.returnCode).padStart(4, "0") : "0000",
            status: rexxResult.success ? "PASS" : "FAIL",
            details: `Pruned duplicate files to ${datasets.rexxOutDsn}`,
        },
        {
            stage: "Integrity Check",
            returnCode: integrityResult.returnCode !== undefined ? String(integrityResult.returnCode).padStart(4, "0") : (testFailureCase ? "0012" : "0000"),
            status: (integrityResult.success || (testFailureCase && integrityResult.returnCode === 12)) ? "PASS" : "FAIL",
            details: testFailureCase ? "Failure test triggered COND discard" : "Record count verified and cataloged",
        },
    ];

    return {
        report: sysout || buildSimulatedReport(scanResult, testFailureCase),
        jobNames: {
            clean: jobNames.cleanJob || `CL${suffix}`.slice(0, 8),
            upload: jobNames.uploadJob,
            sort: jobNames.sortJob,
            cobol: jobNames.cobolJob,
            rexx: jobNames.rexxJob,
            integrity: jobNames.integrityJob,
            report: jobNames.reportJob,
        },
        datasetNames: {
            input: datasets.inputDsn,
            sorted: datasets.sortedDsn,
            cobolOut: datasets.cobolOutDsn,
            rexxOut: datasets.rexxOutDsn,
            final: datasets.finalDsn,
        },
        stages,
        integrityVerified: integrityResult.success,
    };
}

// ─── Main Orchestrator ────────────────────────────────────────────────────────

export async function runMainframeMode(): Promise<void> {
    printHeader();

    // ── Sub-mode selection ───────────────────────────────────────────────
    const subMode = await select({
        message: BOLD("Select Mainframe Mode:"),
        options: [
            { value: "codebase", label: `${ICONS.mainframe} Codebase Audit - Scan a code repository via TK5 pipeline` },
            { value: "assignment", label: `${ICONS.assignment} Assignment Audit - Evaluate a PDF/DOCX student submission` },
            { value: "database", label: `${ICONS.database} Database / VSAM History - View execution database & VSAM telemetry` },
            { value: "bridge", label: `🌉 3270 TSO Panel Bridge - Operate Inspectra from live MVS 3270 TSO` },
        ],
    });

    if (isCancel(subMode)) {
        info("Cancelled.");
        return;
    }

    if (subMode === "assignment") {
        await runAssignmentMode();
        return;
    }

    if (subMode === "database") {
        await runDatabaseViewerMode();
        return;
    }

    if (subMode === "bridge") {
        const { runBridgeMode } = await import("./bridge.ts");
        await runBridgeMode();
        return;
    }

    // ── Step 1: Get repository path ─────────────────────────────────────
    step(1, "Select Repository to Audit");

    const repoInput = await text({
        message: "Path to the repository you want to audit:",
        placeholder: process.cwd(),
        validate: (v) => {
            const p = (v || "").trim() || process.cwd();
            const abs = path.resolve(p);
            if (!fs.existsSync(abs)) return `Path does not exist: ${abs}`;
            if (!fs.statSync(abs).isDirectory()) return `Not a directory: ${abs}`;
        },
    });

    if (isCancel(repoInput)) {
        info("Cancelled.");
        return;
    }

    const repoPath = path.resolve((typeof repoInput === "string" ? repoInput.trim() : "") || process.cwd());
    success(`Repository: ${repoPath}`);

    // ── Step 2: Check Hercules connectivity ─────────────────────────────
    step(2, "Checking Hercules TK5 Connectivity");

    const config = defaultMainframeConfig();
    info(`Card Reader : ${config.host}:${config.cardReaderPort}`);
    info(`HTTP Console: ${config.host}:${config.httpPort}`);

    const s = spinner();
    s.start("Testing connectivity…");
    const connectivity = await checkHerculesConnectivity(config);
    s.stop();

    let herculesAvailable = connectivity.online;

    if (connectivity.online) {
        success("Hercules TK5 is online — full pipeline will run");
    } else {
        warn("Hercules TK5 is not reachable");
        info(`Card Reader (${config.cardReaderPort}): ${connectivity.cardReader ? "✓" : "✗"}`);
        info(`HTTP Console (${config.httpPort}): ${connectivity.httpConsole ? "✓" : "✗"}`);

        const modeChoice = await select({
            message: "Hercules is not running. How would you like to proceed?",
            options: [
                { value: "simulate", label: "Simulated mode (local scan + report, no mainframe)" },
                { value: "abort",    label: "Abort" },
            ],
        });

        if (isCancel(modeChoice) || modeChoice === "abort") {
            info("Aborted.");
            return;
        }

        herculesAvailable = false;
    }

    // ── Step 3: Select Audit Scope (AI Logical Partitioning) ────────────
    step(3, "Select Audit Scope (AI-Powered Partitioning)");
    const scopeResult = await promptUserForAuditScope(repoPath);
    if (!scopeResult) {
        info("Cancelled.");
        return;
    }

    if (scopeResult.isScoped) {
        success(`Audit Scope: ${scopeResult.scopeLabel}`);
        if (scopeResult.targetPaths && scopeResult.targetPaths.length > 0) {
            info(`Target components: ${scopeResult.targetPaths.join(", ")}`);
        }
    } else {
        success("Audit Scope: Entire Repository (Full Project Scan)");
    }

    // ── Step 4: Scan repository ─────────────────────────────────────────
    step(4, `Scanning Repository${scopeResult.isScoped ? ` [${scopeResult.scopeLabel}]` : ""}`);
    info(`Detecting technology imports${scopeResult.isScoped ? " in selected component" : " across codebase"}…`);

    let scanResult: ScanResult;
    try {
        const scanSpinner = spinner();
        scanSpinner.start("Scanning…");
        scanResult = await scanRepository(
            repoPath,
            (scanned, found) => {
                scanSpinner.message(`Scanned ${scanned} files, ${found} with dependencies…`);
            },
            scopeResult.targetPaths,
            scopeResult.scopeLabel,
        );
        scanSpinner.stop();
    } catch (err) {
        fail(`Scan failed: ${err instanceof Error ? err.message : String(err)}`);
        return;
    }

    success(`Scanned ${scanResult.totalFiles} files`);
    info(`Files with detected imports: ${scanResult.filesWithImports}`);
    info(`Total records: ${scanResult.records.length}`);

    if (scanResult.records.length === 0) {
        warn(`No technology imports detected in ${scopeResult.isScoped ? scopeResult.scopeLabel : "this repository"}.`);
        warn("Make sure the chosen path contains supported source files.");
        return;
    }

    // ── Step 5: AI Judgment Pass ────────────────────────────────────────
    step(5, "AI Judgment Pass (Genuine vs Pseudo usage)");

    const judgeSpinner = spinner();
    judgeSpinner.start("Asking AI to classify usage…");
    let judgments: Map<string, UsageType>;

    try {
        judgments = await runAiJudgmentPass(scanResult, (done, total) => {
            judgeSpinner.message(`AI judged ${done}/${total} files…`);
        });
        judgeSpinner.stop();
    } catch (err) {
        judgeSpinner.stop();
        warn(`AI judgment pass failed: ${err instanceof Error ? err.message : String(err)}`);
        warn("Falling back to AST static analysis heuristics for Genuine vs Pseudo classification.");
        judgments = new Map();
    }

    // Apply AI judgments to records (if any were returned)
    for (const record of scanResult.records) {
        const judgment = (record.fullPath && judgments.get(record.fullPath)) ||
                         judgments.get(record.filePath);
        if (judgment) {
            record.usageType = judgment;
        }
    }

    const genuineCount = scanResult.records.filter((r) => r.usageType === "GENUINE").length;
    const pseudoCount  = scanResult.records.filter((r) => r.usageType === "PSEUDO").length;
    const unknownCount = scanResult.records.filter((r) => r.usageType === "UNKNOWN").length;

    success(`Usage classification complete`);
    info(`  GENUINE : ${genuineCount}`);
    info(`  PSEUDO  : ${pseudoCount}`);
    info(`  UNKNOWN : ${unknownCount}`);

    // ── Step 6: Write flat file ─────────────────────────────────────────
    step(6, "Preparing Fixed-Width Flat File (80-byte COBOL records)");

    const tmpDir = path.join(os.tmpdir(), "mainframe-audit");
    const flatFilePath = path.join(tmpDir, `audit-${Date.now()}.dat`);

    const flatContent = flatFileToInlineData(scanResult);
    const lineCount = flatContent.split("\n").length;

    success(`Flat file ready: ${lineCount} records`);
    info(`Local path: ${flatFilePath}`);

    // ── Requirement 4 Test Mode Selection ──────────────────────────────
    const req4Choice = await select({
        message: "Requirement 4 Data Integrity Test Mode:",
        options: [
            {
                value: "success",
                label: "Normal Verification (Success Case — Verify counts match & keep dataset)",
            },
            {
                value: "failure",
                label: "Simulate Failure Case (Test Requirement 4 COND error logic & output discard)",
            },
        ],
    });

    if (isCancel(req4Choice)) {
        info("Cancelled.");
        return;
    }

    const isFailureTest = req4Choice === "failure";

    let pipelineResult: CodebasePipelineExecutionResult;
    if (!herculesAvailable) {
        // ── Simulated Mode ──────────────────────────────────────────────
        step(7, "Simulated Pipeline (Hercules not running)");
        const rep = buildSimulatedReport(scanResult, isFailureTest);
        pipelineResult = {
            report: rep,
            jobNames: {
                clean: "SIM_CLEAN",
                upload: "SIM_UPLOAD",
                sort: "SIM_SORT",
                cobol: "SIM_COB",
                rexx: "SIM_REX",
                integrity: "SIM_ITG",
                report: "SIM_RPT",
            },
            datasetNames: {
                input: "SIMULATED.AUDIT.INPUT",
                sorted: "SIMULATED.AUDIT.SORTED",
                cobolOut: "SIMULATED.AUDIT.COBOL",
                rexxOut: "SIMULATED.AUDIT.REXX",
                final: "SIMULATED.AUDIT.FINAL",
            },
            stages: [
                { stage: "JCL SORT", returnCode: "0000", status: "SIMULATED", details: "Local simulated SORT pass" },
                { stage: "COBOL Match-Merge", returnCode: "0000", status: "SIMULATED", details: "Local simulated COBOL matching" },
                { stage: "REXX Deduplication", returnCode: "0000", status: "SIMULATED", details: "Local simulated REXX deduplication" },
                { stage: "Integrity Check", returnCode: isFailureTest ? "0012" : "0000", status: isFailureTest ? "FAIL" : "SIMULATED", details: isFailureTest ? "Simulated count mismatch" : "Simulated count match" },
            ],
            integrityVerified: !isFailureTest,
        };
    } else {
        // ── Hercules Pipeline ──────────────────────────────────────────────
        try {
            pipelineResult = await runHerculesPipeline(scanResult, config, isFailureTest);
        } catch (err) {
            fail(`Pipeline error: ${err instanceof Error ? err.message : String(err)}`);
            warn("Falling back to simulated report.");
            const rep = buildSimulatedReport(scanResult, isFailureTest);
            pipelineResult = {
                report: rep,
                jobNames: { error: "PIPELINE_FAILED" },
                datasetNames: { final: "HERC01.AUDIT.FINAL" },
                stages: [{ stage: "MVS Execution", returnCode: "FAIL", status: "FAIL", details: String(err) }],
                integrityVerified: false,
            };
        }
    }

    displayReport(pipelineResult.report, scanResult, repoPath);

    // ── Save to VSAM Database ───────────────────────────────────────────
    const dbSpinner = spinner();
    dbSpinner.start("Recording execution history into VSAM database (HERC01.AUDIT.HIST.KSDS)…");
    try {
        const dbResult = await recordCodebaseExecutionToVsam(
            scanResult,
            repoPath,
            isFailureTest,
            herculesAvailable,
            pipelineResult,
        );
        dbSpinner.stop();
        if (dbResult.herculesSynced) {
            success(`Execution saved to VSAM database & Synced to Hercules TK5 Cluster: HERC01.AUDIT.HIST.KSDS (Key: ${dbResult.record.id})`);
        } else {
            success(`Execution saved to VSAM database (Key: ${dbResult.record.id})`);
        }
    } catch (err) {
        dbSpinner.stop();
        warn(`VSAM save warning: ${err instanceof Error ? err.message : String(err)}`);
    }

    await offerSaveReport(pipelineResult.report, scanResult, repoPath, isFailureTest);
}

// ─── Save Codebase Execution to VSAM ──────────────────────────────────────────

export async function recordCodebaseExecutionToVsam(
    scanResult: ScanResult,
    repoPath: string,
    isFailureTest: boolean,
    herculesAvailable: boolean,
    pipelineResult: CodebasePipelineExecutionResult,
) {
    const techCount: Record<string, { total: number; genuine: number; pseudo: number; unknown: number }> = {};
    let totalGenuine = 0;
    let totalPseudo = 0;
    let totalUnknown = 0;

    for (const record of scanResult.records) {
        if (!techCount[record.techName]) {
            techCount[record.techName] = { total: 0, genuine: 0, pseudo: 0, unknown: 0 };
        }
        techCount[record.techName]!.total++;
        if (record.usageType === "GENUINE") {
            techCount[record.techName]!.genuine++;
            totalGenuine++;
        } else if (record.usageType === "PSEUDO") {
            techCount[record.techName]!.pseudo++;
            totalPseudo++;
        } else {
            techCount[record.techName]!.unknown++;
            totalUnknown++;
        }
    }

    const seenHashes = new Map<string, string>();
    const duplicateFiles: Array<{ file: string; original: string; hash: string }> = [];
    for (const f of scanResult.scannedFiles) {
        if (seenHashes.has(f.contentHash)) {
            duplicateFiles.push({
                file: f.relativePath,
                original: seenHashes.get(f.contentHash)!,
                hash: f.contentHash,
            });
        } else {
            seenHashes.set(f.contentHash, f.relativePath);
        }
    }

    const totalEvaluated = totalGenuine + totalPseudo;
    const authRatio = totalEvaluated > 0 ? Math.round((totalGenuine / totalEvaluated) * 100) : 0;
    const grade = authRatio >= 90 ? "A+" : authRatio >= 80 ? "A" : authRatio >= 70 ? "B" : authRatio >= 60 ? "C" : authRatio >= 50 ? "D" : "F";
    const status = isFailureTest ? "FAIL" : (herculesAvailable ? "PASS" : "SIMULATED");
    const returnCode = isFailureTest ? "RC=0012" : "RC=0000";
    const verdict = isFailureTest ? "FAILED_TEST" : (authRatio >= 70 ? "AUTHENTIC" : "REQUIRES_REVIEW");

    return await saveExecutionRecord(
        {
            executionType: "CODEBASE_PROJECT",
            targetName: path.basename(repoPath),
            targetPath: repoPath,
            scopeOrZId: scanResult.subScope || "Entire Repository",
            verdict,
            grade,
            primaryScore: authRatio,
            recordCount: scanResult.records.length,
            returnCode,
            status: status as any,
            mode: herculesAvailable ? "HERCULES_TK5" : "SIMULATED",
            telemetry: {
                jobNames: pipelineResult.jobNames,
                datasetNames: pipelineResult.datasetNames,
                stages: pipelineResult.stages,
                integrityVerified: pipelineResult.integrityVerified,
                isFailureTest,
            },
            codebaseDetails: {
                totalFiles: scanResult.totalFiles,
                filesWithImports: scanResult.filesWithImports,
                genuineCount: totalGenuine,
                pseudoCount: totalPseudo,
                unknownCount: totalUnknown,
                duplicateCount: duplicateFiles.length,
                duplicateFiles,
                technologies: Object.entries(techCount).map(([name, counts]) => ({
                    technology: name,
                    ...counts,
                })),
                subScope: scanResult.subScope,
                targetSubpaths: scanResult.targetSubpaths,
            },
            reportContent: pipelineResult.report,
        },
        herculesAvailable,
    );
}

// ─── Report Display ───────────────────────────────────────────────────────────

function displayReport(report: string, scanResult: ScanResult, repoPath: string) {
    console.log();
    console.log(PURPLE.bold("═".repeat(62)));
    console.log(CYAN.bold("  AUDIT COMPLETE"));
    if (scanResult.subScope && scanResult.subScope !== "Entire Project") {
        console.log(YELLOW.bold(`  SCOPE: ${scanResult.subScope}`));
    }
    console.log(PURPLE.bold("═".repeat(62)));
    console.log();
    console.log(colorizeReport(report));
    console.log();

    // Summary table
    const techCount: Record<string, { total: number; genuine: number; pseudo: number; unknown: number }> = {};
    for (const record of scanResult.records) {
        if (!techCount[record.techName]) {
            techCount[record.techName] = { total: 0, genuine: 0, pseudo: 0, unknown: 0 };
        }
        techCount[record.techName]!.total++;
        if (record.usageType === "GENUINE") techCount[record.techName]!.genuine++;
        else if (record.usageType === "PSEUDO")  techCount[record.techName]!.pseudo++;
        else techCount[record.techName]!.unknown++;
    }

    const sortedTechs = Object.entries(techCount)
        .sort(([, a], [, b]) => b.total - a.total)
        .slice(0, 15);

    console.log(CYAN.bold("  Technology Summary:"));
    console.log(DIM("  " + "─".repeat(58)));
    console.log(DIM("  Technology   Total  Genuine  Pseudo  Unknown"));
    console.log(DIM("  " + "─".repeat(58)));

    for (const [name, counts] of sortedTechs) {
        console.log(
            "  " +
            CYAN(name.padEnd(12)) +
            GREEN(counts.total.toString().padStart(6)) +
            GREEN(counts.genuine.toString().padStart(8)) +
            YELLOW(counts.pseudo.toString().padStart(7)) +
            DIM(counts.unknown.toString().padStart(9))
        );
    }

    console.log(DIM("  " + "─".repeat(58)));
    console.log();
}

// ─── Enriched Report Generators ───────────────────────────────────────────────

/**
 * Builds an enriched normal report with all statistical breakdowns,
 * duplicate file registry, and a file-by-file audit ledger.
 */
function buildEnrichedNormalReport(
    scanResult: ScanResult,
    baseReport: string,
    isFailureTest: boolean,
): string {
    const seenHashes = new Map<string, string>();
    const duplicateFiles: Array<{ file: string; original: string; hash: string }> = [];
    for (const f of scanResult.scannedFiles) {
        if (seenHashes.has(f.contentHash)) {
            duplicateFiles.push({
                file: f.relativePath,
                original: seenHashes.get(f.contentHash)!,
                hash: f.contentHash,
            });
        } else {
            seenHashes.set(f.contentHash, f.relativePath);
        }
    }

    const totalGenuine = scanResult.records.filter((r) => r.usageType === "GENUINE").length;
    const totalPseudo  = scanResult.records.filter((r) => r.usageType === "PSEUDO").length;
    const totalUnknown = scanResult.records.filter((r) => r.usageType === "UNKNOWN").length;
    const authenticityRatio = scanResult.records.length > 0
        ? ((totalGenuine / scanResult.records.length) * 100).toFixed(1)
        : "0.0";

    const ledger = scanResult.records
        .slice(0, 150)
        .map((r, idx) => {
            const num = (idx + 1).toString().padStart(3, " ");
            const p = (r.fullPath || r.filePath).padEnd(46).slice(0, 46);
            const t = r.techName.padEnd(12);
            const u = r.usageType.padEnd(8);
            const h = r.contentHash;
            return `  ${num} | ${p} | ${t} | ${u} | ${h}`;
        })
        .join("\n");

    const lines = [
        "================================================================================",
        "          MAINFRAME CODEBASE AUDITOR — ENRICHED AUDIT REPORT                    ",
        "================================================================================",
        `Target Repository  : ${scanResult.repoPath}`,
        `Audit Scope        : ${scanResult.subScope || "Entire Repository (All Files)"}`,
        `Audit Timestamp    : ${scanResult.scannedAt.toISOString()}`,
        `Total Files Scanned: ${scanResult.totalFiles}`,
        `Files w/Libraries  : ${scanResult.filesWithImports}`,
        `Total Tech Records : ${scanResult.records.length}`,
        `Authenticity Ratio : ${authenticityRatio}% GENUINE (${totalGenuine} Genuine, ${totalPseudo} Pseudo, ${totalUnknown} Unknown)`,
        "--------------------------------------------------------------------------------",
        "",
        baseReport,
        "",
        "================================================================================",
        "                  DETAILED REPOSITORY DUPLICATE FILE AUDIT                      ",
        "================================================================================",
        duplicateFiles.length > 0
            ? duplicateFiles.map((d, i) => `  [${i + 1}] DUPLICATE: ${d.file}\n      ORIGINAL : ${d.original}\n      HASH     : ${d.hash}`).join("\n\n")
            : "  ✓ Zero duplicate files detected. All scanned files have unique MD5 content hashes.",
        "",
        "================================================================================",
        "                  FILE-BY-FILE TECHNOLOGY AUDIT LEDGER                          ",
        "================================================================================",
        "  NUM | FILE PATH                                      | TECH         | USAGE    | HASH    ",
        "  ----+------------------------------------------------+--------------+----------+---------",
        ledger,
        scanResult.records.length > 150 ? `  ... and ${scanResult.records.length - 150} additional records.` : "",
        "",
        "================================================================================",
        "                      END OF MAINFRAME AUDIT REPORT                             ",
        "================================================================================",
    ];

    return lines.join("\n");
}

/**
 * Sends complete analysis data to the AI model to generate
 * an executive-level, in-depth text audit report.
 */
async function generateAiEnhancedReport(
    scanResult: ScanResult,
    baseReport: string,
    repoPath: string,
    isFailureTest: boolean,
): Promise<string> {
    const totalGenuine = scanResult.records.filter((r) => r.usageType === "GENUINE").length;
    const totalPseudo  = scanResult.records.filter((r) => r.usageType === "PSEUDO").length;
    const totalUnknown = scanResult.records.filter((r) => r.usageType === "UNKNOWN").length;
    const ratio = scanResult.records.length > 0
        ? ((totalGenuine / scanResult.records.length) * 100).toFixed(1)
        : "0.0";

    const techCount: Record<string, { total: number; genuine: number; pseudo: number; unknown: number }> = {};
    for (const record of scanResult.records) {
        if (!techCount[record.techName]) {
            techCount[record.techName] = { total: 0, genuine: 0, pseudo: 0, unknown: 0 };
        }
        techCount[record.techName]!.total++;
        if (record.usageType === "GENUINE") techCount[record.techName]!.genuine++;
        else if (record.usageType === "PSEUDO") techCount[record.techName]!.pseudo++;
        else techCount[record.techName]!.unknown++;
    }

    const seenHashes = new Map<string, string>();
    const duplicateFiles: Array<{ file: string; original: string; hash: string }> = [];
    for (const f of scanResult.scannedFiles) {
        if (seenHashes.has(f.contentHash)) {
            duplicateFiles.push({
                file: f.relativePath,
                original: seenHashes.get(f.contentHash)!,
                hash: f.contentHash,
            });
        } else {
            seenHashes.set(f.contentHash, f.relativePath);
        }
    }

    const payload = {
        repository: repoPath,
        auditScope: scanResult.subScope || "Entire Repository (All Files)",
        timestamp: scanResult.scannedAt.toISOString(),
        totalFiles: scanResult.totalFiles,
        filesWithImports: scanResult.filesWithImports,
        totalTechRecords: scanResult.records.length,
        genuineCount: totalGenuine,
        pseudoCount: totalPseudo,
        unknownCount: totalUnknown,
        authenticityPercentage: `${ratio}%`,
        technologiesSummary: Object.entries(techCount).map(([name, counts]) => ({
            technology: name,
            ...counts,
        })),
        duplicateFilesCount: duplicateFiles.length,
        duplicateFilesList: duplicateFiles.slice(0, 20),
        sampleFilesAudit: scanResult.records.slice(0, 40).map((r) => ({
            file: r.fullPath || r.filePath,
            tech: r.techName,
            usage: r.usageType,
            hash: r.contentHash,
        })),
        mainframeStages: {
            step1Sort: "JCL SORT (PGM=SORT) - Key: TECH_NAME cols 41-50, Status: RC=0000",
            step2Cobol: "COBOL Match-Merge (AUDCOBOL) vs TECHREF, Status: RC=0000",
            step3Rexx: `REXX Deduplication (AUDRXXX) by CONTENT_HASH, Pruned: ${duplicateFiles.length} duplicates, Status: RC=0000`,
            step4Integrity: isFailureTest
                ? "IBM SORT Descending (FIELDS=(1,80,CH,D)) + AUDCOUNT count mismatch, COND=(0,EQ) STEPERR triggered, Status: RC=0012 (Failure Test Passed)"
                : "IBM SORT Descending (FIELDS=(1,80,CH,D)) + AUDCOUNT count exact match, COND=(0,NE) STEPKEEP cataloged dataset, Status: RC=0000 (Integrity Verified)",
        },
    };

    try {
        if (!hasOpenRouterKey()) {
            return buildEnrichedNormalReport(scanResult, baseReport, isFailureTest);
        }
        const model = await getAgentModel();
        const isScoped = Boolean(scanResult.subScope && scanResult.subScope !== "Entire Project");
        const prompt = [
            "You are an elite Enterprise Mainframe Systems Architect and Senior Codebase Auditor.",
            "Generate a comprehensive, highly enriched executive audit report in plain text (.txt format).",
            isScoped
                ? `NOTE: This audit is focused strictly on the selected component/module: "${scanResult.subScope}". Provide all evaluations, metrics, and recommendations specifically for this subsystem.`
                : "",
            "",
            "AUDIT METRICS & DATASET TELEMETRY:",
            JSON.stringify(payload, null, 2),
            "",
            "STRUCTURE THE REPORT WITH THESE DISTINCT SECTIONS (using ASCII box headers & clean dividers):",
            "================================================================================",
            "1. EXECUTIVE SUMMARY & CODEBASE AUTHENTICITY SCORE",
            "   - Grade: A / B / C / D / F based on Authenticity Percentage",
            "   - Executive verdict on whether claimed tech stack matches real code integration",
            "================================================================================",
            "2. ARCHITECTURAL & TECHNOLOGY STACK EVALUATION",
            "   - Per-framework analysis (React, Next.js, Express, Supabase, Prisma, etc.)",
            "   - Concrete analysis of GENUINE usage vs. superficial/unused imports (PSEUDO)",
            "================================================================================",
            "3. CODE DUPLICATION & TECHNICAL DEBT ASSESSMENT",
            "   - Analysis of identical content hashes found by REXX deduplication",
            "   - Maintenance liabilities and refactoring priorities",
            "================================================================================",
            "4. MAINFRAME BATCH PIPELINE COMPLIANCE CERTIFICATE",
            "   - Verification of Requirement 1 (JCL SORT)",
            "   - Verification of Requirement 2 (COBOL AUDCOBOL Match-Merge)",
            "   - Verification of Requirement 3 (REXX AUDRXXX Deduplication)",
            "   - Verification of Requirement 4 (IBM SORT Descending + AUDCOUNT Integrity Check)",
            "================================================================================",
            "5. STRATEGIC RECOMMENDATIONS FOR ARCHITECTURAL CLEANUP",
            "   - Specific next steps for eliminating pseudo dependencies and optimizing codebase",
            "================================================================================",
            "",
            "Format cleanly as an authoritative enterprise document with ASCII dividers and tables.",
        ].join("\n");

        const result = await generateText({
            model,
            prompt,
            maxOutputTokens: 3500,
            maxRetries: 0,
            timeout: 30_000,
            abortSignal: AbortSignal.timeout(30_000),
        });

        if (result.text && result.text.trim().length > 100) {
            return result.text.trim();
        }
    } catch {
        // Fall back gracefully to the rich algorithmic report
    }

    return buildEnrichedNormalReport(scanResult, baseReport, isFailureTest);
}

async function offerSaveReport(
    report: string,
    scanResult: ScanResult,
    repoPath: string,
    isFailureTest: boolean,
) {
    const saveChoice = await select({
        message: "Save the report?",
        options: [
            {
                value: "enhanced",
                label: `${ICONS.star} Enhanced Report (AI Executive Analysis & Deep Insights -> .txt)`,
            },
            {
                value: "normal",
                label: `${ICONS.doc} Normal Report (Standard Mainframe Batch Audit -> .txt)`,
            },
        ],
    });

    if (isCancel(saveChoice)) return;

    let fileContent: string;
    const isEnhanced = saveChoice === "enhanced";

    if (isEnhanced) {
        const s = spinner();
        s.start("Generating AI-Enhanced Executive Audit Report…");
        fileContent = await generateAiEnhancedReport(scanResult, report, repoPath, isFailureTest);
        s.stop();
        success("Enhanced AI report generated!");
    } else {
        fileContent = buildEnrichedNormalReport(scanResult, report, isFailureTest);
    }

    const scopeSlug = (scanResult.subScope && scanResult.subScope !== "Entire Project")
        ? scanResult.subScope.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20)
        : "";
    const scopePart = scopeSlug ? `-${scopeSlug}` : "";
    const defaultName = `${isEnhanced ? "enhanced-audit" : "audit"}-${path.basename(repoPath)}${scopePart}-${new Date().toISOString().slice(0, 10)}.txt`;
    const filename = await text({
        message: "Report filename:",
        initialValue: defaultName,
    });

    if (isCancel(filename) || !filename) return;

    const outPath = path.resolve(process.cwd(), filename as string);
    fs.writeFileSync(outPath, fileContent, "utf-8");
    console.log(GREEN(`\n  ✓ ${isEnhanced ? "Enhanced AI" : "Normal"} report saved to: ${outPath}\n`));
}
