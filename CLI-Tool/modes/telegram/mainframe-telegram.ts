/**
 * Telegram runner for Mainframe Modes:
 *   1. /audit      — Codebase Audit (Scan → TK5 Pipeline / Simulation → VSAM DB)
 *   2. /assignment — Student Assignment Audit (PDF/DOCX OCR + Analysis + TK5 + VSAM DB)
 *   3. /history    — Browse, filter & inspect VSAM Database execution history
 *   4. /status     — View live MVS TK5 ports, connectivity, AI & timeout settings
 */

import fs from "node:fs";
import path from "node:path";
import { scanRepository } from "../mainframe/scanner.ts";
import { defaultMainframeConfig } from "../mainframe/types.ts";
import type { ScanResult } from "../mainframe/types.ts";
import {
    checkHerculesConnectivity,
    submitJcl,
    pollJobUntilComplete,
    getJobSysout,
} from "../mainframe/hercules-client.ts";
import {
    buildDeleteDatasetsJcl,
    buildUploadJcl,
    buildSortJcl,
    buildCobolJcl,
    buildRexxJcl,
    buildStep4IntegrityJcl,
    buildReportJcl,
    generateJobNames,
    buildDatasetNames,
} from "../mainframe/jcl-templates.ts";
import { flatFileToInlineData } from "../mainframe/flat-file-writer.ts";
import {
    saveExecutionRecord,
    queryRecords,
    getRecordById,
    loadAllRecords,
} from "../mainframe/database/index.ts";
import type { VsamQueryFilter } from "../mainframe/database/index.ts";
import { executeAssignmentAuditPipeline } from "../mainframe/assignment/orchestrator.ts";
import { getConfig, maskSecret } from "../../config/settings.ts";
import { clip, escapeHtml } from "./text.ts";

export type TgCtx = {
    reply: (t: string, o?: object) => Promise<unknown>;
    replyWithDocument?: (doc: { source: Buffer; filename: string }, extra?: object) => Promise<unknown>;
};

// ─── Codebase Helpers ─────────────────────────────────────────────────────────

interface CodebasePipelineSummary {
    sysout: string | null;
    jobNames: Record<string, string>;
    datasetNames: Record<string, string>;
    stages: Array<{ stage: string; returnCode: string; status: "PASS" | "FAIL" | "SIMULATED"; details?: string }>;
    integrityVerified: boolean;
}

function summarizeScanStats(scanResult: ScanResult) {
    const techCount: Record<string, { total: number; genuine: number; pseudo: number; unknown: number }> = {};
    let genuineCount = 0;
    let pseudoCount = 0;
    let unknownCount = 0;

    for (const record of scanResult.records) {
        if (!techCount[record.techName]) {
            techCount[record.techName] = { total: 0, genuine: 0, pseudo: 0, unknown: 0 };
        }
        techCount[record.techName]!.total++;
        if (record.usageType === "GENUINE") {
            techCount[record.techName]!.genuine++;
            genuineCount++;
        } else if (record.usageType === "PSEUDO") {
            techCount[record.techName]!.pseudo++;
            pseudoCount++;
        } else {
            techCount[record.techName]!.unknown++;
            unknownCount++;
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

    const evaluated = genuineCount + pseudoCount;
    const authRatio = evaluated > 0 ? Math.round((genuineCount / evaluated) * 100) : 0;
    const grade = authRatio >= 90 ? "A+" : authRatio >= 80 ? "A" : authRatio >= 70 ? "B" : authRatio >= 60 ? "C" : authRatio >= 50 ? "D" : "F";

    return { techCount, genuineCount, pseudoCount, unknownCount, duplicateFiles, authRatio, grade };
}

function buildCodebaseReportHtml(
    scanResult: ScanResult,
    modeLabel: string,
    summary: CodebasePipelineSummary,
    vsamKey?: string,
    herculesSynced?: boolean,
): string {
    const stats = summarizeScanStats(scanResult);

    const topTechs = Object.entries(stats.techCount)
        .sort(([, a], [, b]) => b.total - a.total)
        .slice(0, 10)
        .map(([name, counts]) => `• <code>${escapeHtml(name.padEnd(12))}</code> ${counts.total} (G:${counts.genuine}, P:${counts.pseudo})`)
        .join("\n");

    const stageLines = summary.stages
        .map((s) => {
            const icon = s.status === "PASS" ? "✅" : s.status === "SIMULATED" ? "⚠️" : "❌";
            return `• ${escapeHtml(s.stage)} — <code>RC=${escapeHtml(s.returnCode)}</code> ${icon}`;
        })
        .join("\n");

    const parts = [
        `<b>🖥️ Mainframe Codebase Audit Report</b>`,
        ``,
        `<b>Repository:</b> <code>${escapeHtml(scanResult.repoPath)}</code>`,
        `<b>Mode:</b> ${modeLabel}`,
        `<b>Grade / Authenticity:</b> <b>${stats.grade}</b> (${stats.authRatio}% Genuine)`,
        `<b>Scanned:</b> ${scanResult.totalFiles} files (${scanResult.filesWithImports} w/ imports, ${scanResult.records.length} records)`,
        `<b>Duplicates Pruned:</b> ${stats.duplicateFiles.length}`,
        ``,
        `<b>📋 Pipeline Stages:</b>`,
        stageLines,
        ``,
        `<b>AI Classification:</b>`,
        `• GENUINE : ${stats.genuineCount}`,
        `• PSEUDO  : ${stats.pseudoCount}`,
        `• UNKNOWN : ${stats.unknownCount}`,
        ``,
        `<b>Top Technologies:</b>`,
        topTechs || "(none detected)",
    ];

    if (vsamKey) {
        parts.push(``, `<b>🗄️ VSAM Key:</b> <code>${escapeHtml(vsamKey)}</code>${herculesSynced ? " (Synced to TK5)" : ""}`);
    }

    if (summary.sysout) {
        parts.push(``, `<b>📋 MVS SYSOUT (excerpt):</b>`, `<pre>${escapeHtml(summary.sysout.slice(0, 1400))}</pre>`);
    }

    return clip(parts.join("\n"), 4000);
}

async function runHerculesPipeline(ctx: TgCtx, scanResult: ScanResult): Promise<CodebasePipelineSummary> {
    const config = defaultMainframeConfig();
    const jobNames = generateJobNames("AUD");
    const suffix = jobNames.suffix || jobNames.uploadJob.slice(-4);
    const datasets = buildDatasetNames(config.datasetPrefix, suffix);
    const flatContent = flatFileToInlineData(scanResult);

    // Pre-clean datasets cleanly (short cap)
    try {
        const cleanJobName = jobNames.cleanJob || `CL${suffix}`.slice(0, 8);
        const cleanJcl = buildDeleteDatasetsJcl(
            cleanJobName,
            [datasets.inputDsn, datasets.sortedDsn, datasets.cobolOutDsn, datasets.rexxOutDsn, datasets.finalDsn],
            config.user,
            config.password,
        );
        await submitJcl(cleanJcl, config);
        await pollJobUntilComplete(cleanJobName, { ...config, pollMaxAttempts: 5 });
    } catch {
        // Proceed even if cleanup poll doesn't finish
    }

    const fmtRc = (rc?: number) => (rc !== undefined ? String(rc).padStart(4, "0") : "0000");

    await ctx.reply(`📤 <b>[REQ 0]</b> Uploading flat file (${scanResult.records.length} records)…`, { parse_mode: "HTML" });
    const uploadJcl = buildUploadJcl(jobNames.uploadJob, datasets.inputDsn, flatContent, 80, config.user, config.password);
    await submitJcl(uploadJcl, config);
    const uploadResult = await pollJobUntilComplete(jobNames.uploadJob, config);
    if (!uploadResult.success) throw new Error(`Upload failed: RC=${uploadResult.returnCode}`);

    await ctx.reply(`🔃 <b>[REQ 1]</b> JCL SORT (RC=${fmtRc(uploadResult.returnCode)} upload OK)…`, { parse_mode: "HTML" });
    const sortJcl = buildSortJcl(jobNames.sortJob, datasets.inputDsn, datasets.sortedDsn, config.user, config.password);
    await submitJcl(sortJcl, config);
    const sortResult = await pollJobUntilComplete(jobNames.sortJob, config);
    if (!sortResult.success) throw new Error(`Sort failed: RC=${sortResult.returnCode}`);

    await ctx.reply(`⚙️ <b>[REQ 2]</b> COBOL Match-Merge (AUDCOBOL)…`, { parse_mode: "HTML" });
    const cobolJcl = buildCobolJcl(jobNames.cobolJob, datasets.sortedDsn, datasets.cobolOutDsn, config.datasetPrefix, config.user, config.password);
    await submitJcl(cobolJcl, config);
    const cobolResult = await pollJobUntilComplete(jobNames.cobolJob, config);

    await ctx.reply(`🔁 <b>[REQ 3]</b> REXX Deduplication (AUDRXXX)…`, { parse_mode: "HTML" });
    const rexxJcl = buildRexxJcl(jobNames.rexxJob, datasets.cobolOutDsn, datasets.rexxOutDsn, config.datasetPrefix, config.user, config.password);
    await submitJcl(rexxJcl, config);
    const rexxResult = await pollJobUntilComplete(jobNames.rexxJob, config);

    await ctx.reply(`🔒 <b>[REQ 4]</b> IBM SORT Descending + Integrity Check…`, { parse_mode: "HTML" });
    const integrityJcl = buildStep4IntegrityJcl(
        jobNames.integrityJob,
        datasets.rexxOutDsn,
        datasets.finalDsn,
        false,
        config.datasetPrefix,
        config.user,
        config.password,
    );
    await submitJcl(integrityJcl, config);
    const integrityResult = await pollJobUntilComplete(jobNames.integrityJob, config);

    await ctx.reply(`📄 <b>[REPORT]</b> Retrieving SYSOUT from MVS…`, { parse_mode: "HTML" });
    const reportTargetDsn = integrityResult.success ? datasets.finalDsn : datasets.rexxOutDsn;
    const reportJcl = buildReportJcl(jobNames.reportJob, reportTargetDsn, config.user, config.password);
    await submitJcl(reportJcl, config);
    await pollJobUntilComplete(jobNames.reportJob, config);
    const sysout = await getJobSysout(jobNames.reportJob, config);

    return {
        sysout: sysout?.trim() || null,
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
        stages: [
            { stage: "Upload to MVS", returnCode: fmtRc(uploadResult.returnCode), status: uploadResult.success ? "PASS" : "FAIL" },
            { stage: "JCL SORT", returnCode: fmtRc(sortResult.returnCode), status: sortResult.success ? "PASS" : "FAIL" },
            { stage: "COBOL Match-Merge", returnCode: fmtRc(cobolResult.returnCode), status: cobolResult.success ? "PASS" : "FAIL" },
            { stage: "REXX Deduplication", returnCode: fmtRc(rexxResult.returnCode), status: rexxResult.success ? "PASS" : "FAIL" },
            { stage: "Integrity Check", returnCode: fmtRc(integrityResult.returnCode), status: integrityResult.success ? "PASS" : "FAIL" },
        ],
        integrityVerified: integrityResult.success,
    };
}

// ─── /audit Entry Point ───────────────────────────────────────────────────────

export async function runMainframeAudit(ctx: TgCtx, repoPath: string): Promise<void> {
    await ctx.reply(`🔍 Scanning <code>${escapeHtml(repoPath)}</code>…`, { parse_mode: "HTML" });

    let scanResult: ScanResult;
    try {
        scanResult = await scanRepository(repoPath);
    } catch (err) {
        await ctx.reply(`❌ Scan failed: ${escapeHtml(err instanceof Error ? err.message : String(err))}`, { parse_mode: "HTML" });
        return;
    }

    if (scanResult.records.length === 0) {
        await ctx.reply(
            `⚠️ No technology imports detected.\n\nScanned ${scanResult.totalFiles} files — no supported imports found.`,
        );
        return;
    }

    await ctx.reply(
        `📊 Scan complete — ${scanResult.totalFiles} files, ${scanResult.records.length} technology records found.\nChecking Hercules TK5 connectivity…`,
    );

    const config = defaultMainframeConfig();
    const connectivity = await checkHerculesConnectivity(config);
    const stats = summarizeScanStats(scanResult);

    let summary: CodebasePipelineSummary;
    let isHerculesLive = false;
    let modeLabel = "⚠️ Simulated (Hercules offline)";

    if (!connectivity.online) {
        await ctx.reply(
            `⚠️ Hercules TK5 not reachable (${escapeHtml(config.host)}:${config.cardReaderPort}/${config.httpPort}). Running simulated pipeline…`,
            { parse_mode: "HTML" },
        );
        summary = {
            sysout: null,
            jobNames: { sort: "SIM_SORT", cobol: "SIM_COB", rexx: "SIM_REX", integrity: "SIM_ITG" },
            datasetNames: { final: "SIMULATED.AUDIT.FINAL" },
            stages: [
                { stage: "[REQ 1] JCL SORT", returnCode: "0000", status: "SIMULATED" },
                { stage: "[REQ 2] COBOL Match-Merge", returnCode: "0000", status: "SIMULATED" },
                { stage: "[REQ 3] REXX Deduplication", returnCode: "0000", status: "SIMULATED" },
                { stage: "[REQ 4] Integrity Check", returnCode: "0000", status: "SIMULATED" },
            ],
            integrityVerified: true,
        };
    } else {
        await ctx.reply(`✅ Hercules TK5 online — running full 4-stage JCL pipeline…`);
        try {
            summary = await runHerculesPipeline(ctx, scanResult);
            isHerculesLive = true;
            modeLabel = "✅ Hercules TK5 Full Pipeline";
        } catch (err) {
            await ctx.reply(
                `⚠️ Pipeline error: ${escapeHtml(err instanceof Error ? err.message : String(err))}\nFalling back to simulated report.`,
                { parse_mode: "HTML" },
            );
            summary = {
                sysout: null,
                jobNames: { sort: "SIM_SORT", cobol: "SIM_COB", rexx: "SIM_REX", integrity: "SIM_ITG" },
                datasetNames: { final: "SIMULATED.AUDIT.FINAL" },
                stages: [
                    { stage: "[REQ 1] JCL SORT", returnCode: "0000", status: "SIMULATED" },
                    { stage: "[REQ 2] COBOL Match-Merge", returnCode: "0000", status: "SIMULATED" },
                    { stage: "[REQ 3] REXX Deduplication", returnCode: "0000", status: "SIMULATED" },
                    { stage: "[REQ 4] Integrity Check", returnCode: "0000", status: "SIMULATED" },
                ],
                integrityVerified: true,
            };
        }
    }

    // Save execution to VSAM Database
    let vsamKey: string | undefined;
    let herculesSynced = false;
    try {
        const plainReport = summary.sysout || `Telegram Mainframe Codebase Audit — ${repoPath} (${stats.authRatio}% Genuine)`;
        const dbRes = await saveExecutionRecord(
            {
                executionType: "CODEBASE_PROJECT",
                targetName: path.basename(repoPath),
                targetPath: repoPath,
                scopeOrZId: "Telegram Audit",
                verdict: stats.authRatio >= 70 ? "AUTHENTIC" : "REQUIRES_REVIEW",
                grade: stats.grade,
                primaryScore: stats.authRatio,
                recordCount: scanResult.records.length,
                returnCode: "RC=0000",
                status: isHerculesLive ? "PASS" : "SIMULATED",
                mode: isHerculesLive ? "HERCULES_TK5" : "SIMULATED",
                telemetry: {
                    jobNames: summary.jobNames,
                    datasetNames: summary.datasetNames,
                    stages: summary.stages,
                    integrityVerified: summary.integrityVerified,
                    isFailureTest: false,
                },
                codebaseDetails: {
                    totalFiles: scanResult.totalFiles,
                    filesWithImports: scanResult.filesWithImports,
                    genuineCount: stats.genuineCount,
                    pseudoCount: stats.pseudoCount,
                    unknownCount: stats.unknownCount,
                    duplicateCount: stats.duplicateFiles.length,
                    duplicateFiles: stats.duplicateFiles,
                    technologies: Object.entries(stats.techCount).map(([name, counts]) => ({
                        technology: name,
                        ...counts,
                    })),
                },
                reportContent: plainReport,
            },
            isHerculesLive,
        );
        vsamKey = dbRes.record.id;
        herculesSynced = dbRes.herculesSynced;
    } catch {
        // Non-fatal DB error
    }

    const htmlReport = buildCodebaseReportHtml(scanResult, modeLabel, summary, vsamKey, herculesSynced);
    await ctx.reply(htmlReport, { parse_mode: "HTML" });
}

// ─── /assignment Runner ───────────────────────────────────────────────────────

export async function runTelegramAssignmentAudit(
    ctx: TgCtx,
    docPath: string,
    problemStatement: string,
    cleanupAfter: boolean = false,
): Promise<void> {
    const cfg = getConfig();
    const timeoutSec = cfg.assignment.timeoutSeconds || 90;

    await ctx.reply(
        [
            `📋 <b>Starting Mainframe Assignment Audit</b>`,
            `• <b>Document:</b> <code>${escapeHtml(path.basename(docPath))}</code>`,
            `• <b>Time Limit:</b> ${timeoutSec}s`,
        ].join("\n"),
        { parse_mode: "HTML" },
    );

    try {
        let lastPhase = 0;
        const result = await executeAssignmentAuditPipeline({
            docPath,
            problemStatement,
            timeoutMs: timeoutSec * 1000,
            interactive: false,
            onPhase: (num, label) => {
                if (num !== lastPhase && (num === 4 || num === 6)) {
                    lastPhase = num;
                    void ctx.reply(`⏳ <i>[${num}/7] ${escapeHtml(label)}…</i>`, { parse_mode: "HTML" }).catch(() => {});
                }
            },
        });

        const r = result.report;
        const a = r.analysis;
        const durationStr = r.executionTimeMs !== undefined ? `${(r.executionTimeMs / 1000).toFixed(1)}s` : "done";

        const stageSummary = r.tk5Verification.stages
            .map((s) => {
                const icon = s.status === "PASS" ? "✅" : s.status === "SIMULATED" ? "⚠️" : "❌";
                return `• ${escapeHtml(s.stage)}: <code>RC=${escapeHtml(String(s.returnCode))}</code> ${icon}`;
            })
            .join("\n");

        const suggestionsSummary = a.suggestions
            .slice(0, 4)
            .map((s, i) => `${i + 1}. <b>[${escapeHtml(s.priority)}]</b> ${escapeHtml(s.description)}`)
            .join("\n") || "None";

        const lines = [
            `<b>📋 Mainframe Assignment Evaluation Report</b>`,
            ...(result.timedOut
                ? [`\n⚠️ <b>TIME LIMIT REACHED (${timeoutSec}s)</b> during <i>${escapeHtml(result.timedOutStage || "Audit")}</i> — generated partial/diagnostic report.`]
                : []),
            ``,
            `<b>📄 Document:</b> <code>${escapeHtml(path.basename(docPath))}</code> (${r.fileType.toUpperCase()}, ${r.pageCount} pages, ${r.totalCodeBlocks} code blocks)`,
            `<b>⏱️ Duration:</b> ${durationStr}`,
            `<b>🎓 Student Z_IDs:</b> ${a.zIdCheck.found.length > 0 ? escapeHtml(a.zIdCheck.found.join(", ")) : "Single Submission"} (${a.zIdCheck.consistent ? "✅ Consistent" : "❌ Inconsistent"})`,
            ``,
            `<b>[1] Completion Status:</b>`,
            `• <b>Verdict:</b> <code>${escapeHtml(a.completionVerdict)}</code>`,
            `• <b>Problem Match:</b> ${a.problemStatementMatchPercent}%`,
            `• <b>Requirements Met:</b> ${a.requirementsMet}/${a.requirementsTotal}`,
            `• <b>Overall Grade:</b> <b>${escapeHtml(a.overallOptimizationGrade)}</b>`,
            ...(a.usedFallback && a.fallbackReason ? [`• <i>Evaluator Note: ${escapeHtml(a.fallbackReason)}</i>`] : []),
            ``,
            `<b>[2] Improvement Suggestions:</b>`,
            suggestionsSummary,
            ``,
            `<b>[3] Mainframe TK5 Verification:</b>`,
            stageSummary,
        ];

        if (result.vsamKey) {
            lines.push(``, `<b>🗄️ VSAM Key:</b> <code>${escapeHtml(result.vsamKey)}</code>${result.herculesSynced ? " (Synced to TK5)" : ""}`);
        }

        await ctx.reply(clip(lines.join("\n"), 4000), { parse_mode: "HTML" });

        if (ctx.replyWithDocument) {
            const safeBase = path.basename(docPath, path.extname(docPath));
            const outFile = `assignment-audit-${safeBase}-${new Date().toISOString().slice(0, 10)}.txt`;
            await ctx.replyWithDocument({
                source: Buffer.from(result.reportText, "utf-8"),
                filename: outFile,
            }).catch(() => {});
        }
    } catch (err) {
        await ctx.reply(`❌ Assignment audit failed: ${escapeHtml(err instanceof Error ? err.message : String(err))}`, { parse_mode: "HTML" });
    } finally {
        if (cleanupAfter) {
            try {
                if (fs.existsSync(docPath)) fs.unlinkSync(docPath);
            } catch {}
        }
    }
}

// ─── /history (VSAM Database Viewer) ──────────────────────────────────────────

export async function sendHistoryOverview(ctx: TgCtx, filterArg?: string): Promise<void> {
    const trimmed = (filterArg || "").trim();

    // If user passed an exact record key (e.g. /history AS-2026...), inspect directly
    if (trimmed && (trimmed.startsWith("CP-") || trimmed.startsWith("AS-"))) {
        const rec = getRecordById(trimmed);
        if (rec) {
            await sendRecordDetails(ctx, rec.id);
            return;
        }
    }

    const filter: VsamQueryFilter = {};
    let titleLabel = "All Records";
    const upper = trimmed.toUpperCase();

    if (upper === "CODE" || upper === "CODEBASE") {
        filter.executionType = "CODEBASE_PROJECT";
        titleLabel = "Codebase Audits";
    } else if (upper === "ASGN" || upper === "ASSIGN" || upper === "ASSIGNMENT") {
        filter.executionType = "ASSIGNMENT";
        titleLabel = "Assignment Audits";
    } else if (upper === "PASS" || upper === "FAIL" || upper === "SIMULATED") {
        filter.status = upper as any;
        titleLabel = `Status: ${upper}`;
    } else if (trimmed) {
        filter.searchKeyword = trimmed;
        titleLabel = `Search: "${trimmed}"`;
    }

    const all = loadAllRecords();
    const matches = queryRecords(filter);

    if (matches.length === 0) {
        await ctx.reply(
            `🗄️ <b>VSAM Execution History (${escapeHtml(titleLabel)})</b>\n\nNo matching records found (${all.length} total stored).\nRun /audit or /assignment to record history.`,
            { parse_mode: "HTML" },
        );
        return;
    }

    const topRecords = matches.slice(0, 8);
    const lines = [
        `🗄️ <b>VSAM KSDS Execution History — ${escapeHtml(titleLabel)}</b>`,
        `Showing ${topRecords.length} of ${matches.length} matching runs (${all.length} total):\n`,
    ];

    topRecords.forEach((r, idx) => {
        const badge = r.executionType === "CODEBASE_PROJECT" ? "🖥️ CODE" : "📋 ASGN";
        const statusIcon = r.status === "PASS" ? "✅" : r.status === "SIMULATED" ? "⚠️" : "❌";
        lines.push(
            `${idx + 1}. <b>${badge}</b> ${statusIcon} <b>[${escapeHtml(r.grade)}]</b> (${r.primaryScore}%) — <b>${escapeHtml(r.targetName.slice(0, 28))}</b>\n` +
            `    <code>${escapeHtml(r.id)}</code> • <code>${escapeHtml(r.returnCode)}</code> • ${escapeHtml(r.timestamp.slice(0, 10))}`,
        );
    });

    const inspectButtons: Array<Array<{ text: string; callback_data: string }>> = [
        [
            { text: "All", callback_data: "hist_filter:ALL" },
            { text: "🖥️ Code", callback_data: "hist_filter:CODE" },
            { text: "📋 Assign", callback_data: "hist_filter:ASGN" },
            { text: "✅ PASS", callback_data: "hist_filter:PASS" },
        ],
    ];

    for (let i = 0; i < Math.min(4, topRecords.length); i += 2) {
        const row: Array<{ text: string; callback_data: string }> = [];
        const r1 = topRecords[i]!;
        row.push({ text: `🔍 #${i + 1} ${r1.targetName.slice(0, 14)}`, callback_data: `hist_view:${r1.id}` });
        if (topRecords[i + 1]) {
            const r2 = topRecords[i + 1]!;
            row.push({ text: `🔍 #${i + 2} ${r2.targetName.slice(0, 14)}`, callback_data: `hist_view:${r2.id}` });
        }
        inspectButtons.push(row);
    }

    await ctx.reply(clip(lines.join("\n"), 4000), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: inspectButtons },
    });
}

export async function sendRecordDetails(ctx: TgCtx, id: string): Promise<void> {
    const rec = getRecordById(id);
    if (!rec) {
        await ctx.reply(`❌ VSAM record not found: <code>${escapeHtml(id)}</code>`, { parse_mode: "HTML" });
        return;
    }

    const stagesText = rec.telemetry.stages
        .map((s) => `• ${escapeHtml(s.stage)}: <code>RC=${escapeHtml(s.returnCode)}</code> [${escapeHtml(s.status)}]`)
        .join("\n");

    const detailsLines: string[] = [
        `<b>🗄️ VSAM KSDS Record Inspection</b>`,
        ``,
        `<b>Key:</b> <code>${escapeHtml(rec.id)}</code>`,
        `<b>Type:</b> ${rec.executionType === "CODEBASE_PROJECT" ? "🖥️ Codebase Audit" : "📋 Assignment Audit"}`,
        `<b>Target:</b> <code>${escapeHtml(rec.targetName)}</code>`,
        `<b>Scope / Z_ID:</b> <code>${escapeHtml(rec.scopeOrZId || "N/A")}</code>`,
        `<b>Timestamp:</b> ${escapeHtml(rec.timestamp)} (Julian: <code>${escapeHtml(rec.julianDate)}</code>)`,
        `<b>Result:</b> <b>${escapeHtml(rec.grade)}</b> (${rec.primaryScore}%) • <code>${escapeHtml(rec.returnCode)}</code> • <b>${escapeHtml(rec.status)}</b>`,
        `<b>Verdict:</b> ${escapeHtml(rec.verdict)}`,
    ];

    if (rec.codebaseDetails) {
        const cd = rec.codebaseDetails;
        detailsLines.push(
            ``,
            `<b>📊 Codebase Breakdown:</b>`,
            `• Files: ${cd.totalFiles} (${cd.filesWithImports} w/ libs) | Duplicates: ${cd.duplicateCount}`,
            `• Genuine: ${cd.genuineCount} | Pseudo: ${cd.pseudoCount} | Unknown: ${cd.unknownCount}`,
        );
    } else if (rec.assignmentDetails) {
        const ad = rec.assignmentDetails;
        detailsLines.push(
            ``,
            `<b>📊 Assignment Breakdown:</b>`,
            `• Format: ${escapeHtml(ad.fileType)} (${ad.pageCount} pages, ${ad.totalCodeBlocks} blocks)`,
            `• Requirements: ${ad.requirementsMet}/${ad.requirementsTotal} | Z_ID Consistent: ${ad.zIdConsistent ? "✅" : "❌"}`,
        );
    }

    detailsLines.push(
        ``,
        `<b>⚙️ Pipeline Telemetry:</b>`,
        stagesText || "(none)",
        ``,
        `<b>💾 Physical 160-Byte VSAM KSDS Record:</b>`,
        `<pre>${escapeHtml(rec.vsamRecord)}</pre>`,
    );

    await ctx.reply(clip(detailsLines.join("\n"), 4000), { parse_mode: "HTML" });
}

// ─── /status Telemetry ────────────────────────────────────────────────────────

export async function sendStatusTelemetry(ctx: TgCtx): Promise<void> {
    const cfg = getConfig();
    const mfCfg = defaultMainframeConfig();
    const conn = await checkHerculesConnectivity(mfCfg);
    const totalRecords = loadAllRecords().length;

    const lines = [
        `<b>🛰️ Inspectra System Status &amp; Settings</b>`,
        ``,
        `<b>🤖 AI Configuration:</b>`,
        `• <b>API Key:</b> ${cfg.openRouterApiKey ? `✅ Configured (<code>${escapeHtml(maskSecret(cfg.openRouterApiKey).replace(/\x1b\[[0-9;]*m/g, ""))}</code>)` : "❌ Not Set"}`,
        `• <b>Default Model:</b> <code>${escapeHtml(cfg.defaultModel)}</code>`,
        `• <b>Vision Model:</b> <code>${escapeHtml(cfg.visionModel || "(same as default)")}</code>`,
        ``,
        `<b>🏛️ Hercules MVS TK5 Telemetry:</b>`,
        `• <b>Host:</b> <code>${escapeHtml(mfCfg.host)}</code> | <b>Mode:</b> <code>${escapeHtml(mfCfg.mode)}</code>`,
        `• <b>Card Reader (${mfCfg.cardReaderPort}):</b> ${conn.cardReader ? "🟢 ONLINE" : "🔴 OFFLINE"}`,
        `• <b>HTTP Console (${mfCfg.httpPort}):</b> ${conn.httpConsole ? "🟢 ONLINE" : "🔴 OFFLINE"}`,
        `• <b>TN3270 Port:</b> <code>${mfCfg.tn3270Port}</code> | <b>User/Prefix:</b> <code>${escapeHtml(mfCfg.user)}</code>`,
        ``,
        `<b>📋 Assignment &amp; VSAM DB:</b>`,
        `• <b>Assignment Timeout:</b> ${cfg.assignment.timeoutSeconds}s (Max PDF pages: ${cfg.assignment.maxPdfPages})`,
        `• <b>VSAM Records Stored:</b> ${totalRecords}`,
    ];

    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
}
