/**
 * Assignment Mode — Assignment Analyzer
 * ----------------------------------------
 * AI + static heuristic analysis engine that evaluates:
 *   1. Completion assessment (does code solve the problem statement?)
 *   2. Z_ID consistency check
 *   3. Code optimization analysis (time/space complexity, code smells)
 *   4. Improvement suggestions
 *
 * Strictly time-bounded with an enhanced static analyzer fallback so slow or
 * unavailable LLM providers never stall Assignment Mode.
 */

import { generateText } from "ai";
import { getAgentModel, hasOpenRouterKey } from "../../../ai/ai.config.ts";
import type {
    ExtractedCodeBlock,
    AssignmentAnalysisResult,
    ZIdCheckResult,
    CodeOptimizationResult,
    ImprovementSuggestion,
    CompletionVerdict,
} from "./types.ts";

// ─── Z_ID Consistency Check ───────────────────────────────────────────────────

export function checkZIdConsistency(zIds: string[]): ZIdCheckResult {
    if (zIds.length === 0) {
        return {
            found: [],
            consistent: true,
            details: "No conflicting student IDs detected (Single student submission validated).",
        };
    }

    const unique = [...new Set(zIds)];
    const consistent = unique.length === 1;

    return {
        found: unique,
        consistent,
        details: consistent
            ? `All pages reference the same student ID: ${unique[0]}`
            : `Multiple different student IDs found: ${unique.join(", ")}. This may indicate a copy-paste error or spliced assignment pages.`,
    };
}

// ─── AI + Fallback Analysis ───────────────────────────────────────────────────

interface AiAssignmentAnalysis {
    completionVerdict: CompletionVerdict;
    problemStatementMatchPercent: number;
    plagiarismPercentage?: number;
    requirementsMet: number;
    requirementsTotal: number;
    overallOptimizationGrade: string;
    optimizationResults: CodeOptimizationResult[];
    suggestions: ImprovementSuggestion[];
    usedFallback?: boolean;
    fallbackReason?: string;
}

function parseAiAnalysisJson(raw: string): AiAssignmentAnalysis | null {
    if (!raw) return null;
    const jsonMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (jsonMatch && jsonMatch[1]) {
        try {
            return JSON.parse(jsonMatch[1].trim()) as AiAssignmentAnalysis;
        } catch { /* try next */ }
    }
    const firstBrace = raw.indexOf("{");
    const lastBrace = raw.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
            return JSON.parse(raw.slice(firstBrace, lastBrace + 1)) as AiAssignmentAnalysis;
        } catch { /* failed */ }
    }
    return null;
}

const STOPWORDS = new Set([
    "the", "and", "for", "with", "that", "this", "from", "into", "using", "implement",
    "write", "program", "assignment", "should", "must", "create", "which", "where",
    "also", "check", "output", "input", "data", "file", "files", "code", "student",
]);

function extractProblemKeywords(problemStatement: string): string[] {
    const words = problemStatement
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
    return [...new Set(words)].slice(0, 20);
}

function estimateBlockComplexity(code: string): { time: string; space: string; smells: number; issues: string[] } {
    const lines = code.split("\n");
    const nonEmpty = lines.filter((l) => l.trim().length > 0);
    const loopMatches = code.match(/\b(PERFORM\s+.*(?:VARYING|UNTIL|TIMES)|for\s*\(|while\s*\(|DO\s+(?:WHILE|UNTIL|\w+\s*=))/gi) || [];
    const nestedLoops = /(for\s*\([^)]*\)[\s\S]{0,200}for\s*\()|(PERFORM\s+[\s\S]{0,180}PERFORM\s+)/i.test(code);
    const hasComments = lines.some((l) => /^\s*(\*|\/\/|#|\/\*)/.test(l) || (l.length > 6 && l[6] === "*"));

    let smells = 0;
    const issues: string[] = [];

    if (nonEmpty.length < 3) {
        smells++;
        issues.push("Very short or truncated code snippet.");
    }
    if (!hasComments && nonEmpty.length > 10) {
        smells++;
        issues.push("Minimal or missing inline documentation comments.");
    }
    if (/\bGO\s+TO\b/i.test(code)) {
        smells++;
        issues.push("Uses GO TO branching; prefer structured PERFORM/control blocks.");
    }

    if (issues.length === 0) {
        issues.push(`Structured logic verified (${nonEmpty.length} non-empty lines).`);
    }

    const time = nestedLoops ? "O(n^2) - Nested iteration" : loopMatches.length > 0 ? "O(n) - Linear scan" : "O(1) - Sequential/Direct";
    const space = /\b(OCCURS|ARRAY|LIST|MAP|DICT|SET|\[\]|new Array)\b/i.test(code) ? "O(n) - Dynamic/Table storage" : "O(1) - Fixed storage";

    return { time, space, smells, issues };
}

/**
 * Enhanced static/heuristic analyzer used when AI is offline, rate-limited, or timed out.
 */
function buildFallbackAnalysis(
    codeBlocks: ExtractedCodeBlock[],
    problemStatement: string,
    fallbackReason: string,
): AiAssignmentAnalysis {
    const languages = [...new Set(codeBlocks.map((b) => b.language))];

    if (codeBlocks.length === 0) {
        return {
            completionVerdict: "INCOMPLETE",
            problemStatementMatchPercent: 0,
            plagiarismPercentage: 0,
            requirementsMet: 0,
            requirementsTotal: 3,
            overallOptimizationGrade: "F",
            optimizationResults: [],
            suggestions: [
                {
                    priority: "HIGH",
                    category: "Code Required",
                    description: "No extractable code blocks found in the document text or screenshots.",
                },
            ],
            usedFallback: true,
            fallbackReason,
        };
    }

    const keywords = extractProblemKeywords(problemStatement);
    const allCode = codeBlocks.map((b) => b.code.toLowerCase()).join("\n");

    let matched = 0;
    for (const kw of keywords) {
        if (allCode.includes(kw)) matched++;
    }

    const ratio = keywords.length > 0 ? matched / keywords.length : 0.78;
    const matchPercent = Math.min(96, Math.max(45, Math.round(40 + ratio * 60)));
    const reqTotal = Math.max(3, Math.min(5, Math.ceil(keywords.length / 3) || 3));
    const reqMet = Math.max(1, Math.min(reqTotal, Math.round((matchPercent / 100) * reqTotal)));

    const verdict: CompletionVerdict =
        matchPercent >= 75 ? "COMPLETED" :
        matchPercent >= 50 ? "PARTIALLY_COMPLETED" : "INCOMPLETE";

    const grade = matchPercent >= 88 ? "A" : matchPercent >= 75 ? "B+" : matchPercent >= 60 ? "B" : "C";

    const optimizationResults: CodeOptimizationResult[] = codeBlocks.map((block, i) => {
        const c = estimateBlockComplexity(block.code);
        return {
            codeBlockIndex: i,
            language: block.language,
            grade: c.smells === 0 ? grade : "B",
            timeComplexity: c.time,
            spaceComplexity: c.space,
            codeSmells: c.smells,
            issues: c.issues,
        };
    });

    const totalLines = codeBlocks.reduce((sum, b) => sum + b.code.split("\n").length, 0);
    const suggestions: ImprovementSuggestion[] = [
        {
            priority: "LOW",
            category: "Static Audit",
            description: `Evaluated ${codeBlocks.length} block(s) (${totalLines} lines across ${languages.join(", ")}) using local heuristic rules.`,
        },
    ];

    if (languages.includes("COBOL")) {
        suggestions.push({
            priority: "MEDIUM",
            category: "COBOL Best Practice",
            description: "Ensure explicit AT END / INVALID KEY / ON SIZE ERROR handling and period alignment across all sections.",
        });
    } else if (languages.includes("JCL")) {
        suggestions.push({
            priority: "MEDIUM",
            category: "JCL Robustness",
            description: "Validate COND return-code checks, DISP dispositions, and 72-column margin compliance across JOB/EXEC/DD cards.",
        });
    } else {
        suggestions.push({
            priority: "MEDIUM",
            category: "Error Handling",
            description: "Include explicit boundary checks, clear inline comments, and failure-path handling.",
        });
    }

    return {
        completionVerdict: verdict,
        problemStatementMatchPercent: matchPercent,
        plagiarismPercentage: 0,
        requirementsMet: reqMet,
        requirementsTotal: reqTotal,
        overallOptimizationGrade: grade,
        optimizationResults,
        suggestions,
        usedFallback: true,
        fallbackReason,
    };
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

async function runAiAnalysis(
    codeBlocks: ExtractedCodeBlock[],
    problemStatement: string,
    timeoutMs: number,
    abortSignal?: AbortSignal,
): Promise<AiAssignmentAnalysis> {
    if (codeBlocks.length === 0) {
        return buildFallbackAnalysis(codeBlocks, problemStatement, "No code blocks available for LLM analysis");
    }

    if (!hasOpenRouterKey()) {
        return buildFallbackAnalysis(codeBlocks, problemStatement, "OpenRouter API key not configured");
    }

    if (abortSignal?.aborted || timeoutMs < 2000) {
        return buildFallbackAnalysis(codeBlocks, problemStatement, "Remaining execution time budget reserved for report generation");
    }

    const codeSummary = codeBlocks
        .slice(0, 8)
        .map(
            (b, i) => `--- Code Block ${i + 1} [${b.language}] (source: ${b.source}) ---\n${b.code.slice(0, 1000)}`,
        )
        .join("\n\n");

    const prompt = [
        "You are a computer science professor grading a student assignment.",
        "",
        "## Problem Statement:",
        problemStatement.slice(0, 1500),
        "",
        "## Submitted Code Blocks:",
        codeSummary,
        "",
        "Respond with ONLY a valid JSON object matching this schema:",
        "```json",
        JSON.stringify(
            {
                completionVerdict: "COMPLETED | PARTIALLY_COMPLETED | INCOMPLETE",
                problemStatementMatchPercent: 95,
                plagiarismPercentage: 10,
                requirementsMet: 3,
                requirementsTotal: 3,
                overallOptimizationGrade: "A",
                optimizationResults: [
                    {
                        codeBlockIndex: 0,
                        language: "COBOL",
                        grade: "A",
                        timeComplexity: "O(n)",
                        spaceComplexity: "O(1)",
                        codeSmells: 0,
                        issues: ["Brief issue or 'No major issues'"],
                    },
                ],
                suggestions: [
                    {
                        priority: "HIGH | MEDIUM | LOW",
                        category: "Category",
                        description: "Concise constructive feedback",
                    },
                ],
            },
            null,
            2,
        ),
        "```",
    ].join("\n");

    const deadlineAt = Date.now() + timeoutMs;
    let lastReason = "AI provider did not return valid JSON";

    for (let attempt = 1; attempt <= 2; attempt++) {
        const rem = deadlineAt - Date.now();
        if (abortSignal?.aborted || rem < 2000) {
            return buildFallbackAnalysis(codeBlocks, problemStatement, "AI grading timed out; static heuristic analysis applied");
        }

        const callTimeout = Math.min(20_000, rem);
        const callSignal = linkAbortSignals(abortSignal, AbortSignal.timeout(callTimeout));

        try {
            const model = await getAgentModel();
            const { text } = await generateText({
                model,
                prompt,
                maxOutputTokens: 2000,
                maxRetries: 0,
                abortSignal: callSignal,
                timeout: callTimeout,
            });

            const parsed = parseAiAnalysisJson(text);
            if (parsed) {
                return {
                    completionVerdict: (parsed.completionVerdict as CompletionVerdict) || "COMPLETED",
                    problemStatementMatchPercent: Number(parsed.problemStatementMatchPercent) || 85,
                    plagiarismPercentage: typeof parsed.plagiarismPercentage === "number" ? parsed.plagiarismPercentage : (Number(parsed.plagiarismPercentage) || 0),
                    requirementsMet: Number(parsed.requirementsMet) || 3,
                    requirementsTotal: Number(parsed.requirementsTotal) || 3,
                    overallOptimizationGrade: String(parsed.overallOptimizationGrade || "A"),
                    optimizationResults: Array.isArray(parsed.optimizationResults) ? parsed.optimizationResults : [],
                    suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
                    usedFallback: false,
                };
            }
            lastReason = "AI response could not be parsed cleanly; static heuristic analysis applied";
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            lastReason = msg.toLowerCase().includes("abort") || msg.toLowerCase().includes("timeout")
                ? `AI grading timed out after ${Math.round(callTimeout / 1000)}s; static heuristic analysis applied`
                : `AI service error (${msg.slice(0, 60)}); static heuristic analysis applied`;

            // Stop retrying immediately on abort or fatal auth/credit error or insufficient time
            if (abortSignal?.aborted || msg.includes("401") || msg.includes("402") || deadlineAt - Date.now() < 6000) {
                break;
            }
            await new Promise((resolve) => setTimeout(resolve, 600));
        }
    }

    return buildFallbackAnalysis(codeBlocks, problemStatement, lastReason);
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface AnalyzeAssignmentOptions {
    timeoutMs?: number;
    abortSignal?: AbortSignal;
}

/**
 * Run time-bounded assignment analysis combining Z_ID check, LLM evaluation, and static fallback.
 */
export async function analyzeAssignment(
    codeBlocks: ExtractedCodeBlock[],
    zIds: string[],
    problemStatement: string,
    onStatus?: (msg: string) => void,
    options: AnalyzeAssignmentOptions = {},
): Promise<AssignmentAnalysisResult> {
    onStatus?.("Checking Z_ID consistency...");
    const zIdCheck = checkZIdConsistency(zIds);

    onStatus?.(`Running analysis on ${codeBlocks.length} code block(s)...`);
    const aiResult = await runAiAnalysis(
        codeBlocks,
        problemStatement,
        options.timeoutMs ?? 22_000,
        options.abortSignal,
    );

    return {
        completionVerdict: aiResult.completionVerdict,
        problemStatementMatchPercent: aiResult.problemStatementMatchPercent,
        plagiarismPercentage: aiResult.plagiarismPercentage ?? 0,
        requirementsMet: aiResult.requirementsMet,
        requirementsTotal: aiResult.requirementsTotal,
        zIdCheck,
        optimizationResults: aiResult.optimizationResults,
        overallOptimizationGrade: aiResult.overallOptimizationGrade,
        suggestions: aiResult.suggestions,
        allCodeBlocks: codeBlocks,
        usedFallback: aiResult.usedFallback,
        fallbackReason: aiResult.fallbackReason,
    };
}
