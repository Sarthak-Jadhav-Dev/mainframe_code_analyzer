/**
 * Mainframe Codebase Auditor — Hercules TK5 Client
 * --------------------------------------------------
 * Handles all communication with the Hercules TK5 mainframe emulator.
 *
 * Port Configuration (VERIFIED from HERCULES_PORTS_GUIDE.md):
 *   Port 3505 — Card Reader (JCL submission via TCP socket)  ✅
 *   Port 8038 — HTTP Console (job status / syslog polling)   ✅
 *   Port 3270 — TN3270 Terminal (not used by this client)
 *
 * JCL Submission (Port 3505):
 *   - Raw TCP socket connection
 *   - JCL sent as ASCII, must end with \n/*\n
 *   - No response from server on success
 *
 * Job Status (Port 8038):
 *   - HTTP GET to /cgi-bin/tasks/syslog
 *   - Look for $HASP373 jobname = started
 *   - Look for $HASP395 jobname = ended
 *   - Parse RC=XXXX for return code
 */

import net from "node:net";
import fs from "node:fs";
import type { MainframeConfig, JobResult } from "./types.ts";

// ─── TCP JCL Submission ───────────────────────────────────────────────────────

/**
 * Submit JCL to Hercules card reader via TCP socket on port 3505.
 * The JCL is sent as ASCII. An extra `\n/*\n` is appended automatically.
 */
export function submitJcl(
    jcl: string,
    config: MainframeConfig,
): Promise<void> {
    return new Promise((resolve, reject) => {
        const client = new net.Socket();
        let settled = false;
        let forceCloseTimer: ReturnType<typeof setTimeout> | undefined;

        const finish = (err?: Error) => {
            if (settled) return;
            settled = true;
            if (forceCloseTimer) clearTimeout(forceCloseTimer);
            if (!client.destroyed) client.destroy();
            if (err) reject(err);
            else resolve();
        };

        client.setTimeout(15000);

        client.connect(config.cardReaderPort, config.host, () => {
            // JCL MUST end with /* on a line by itself
            const trimmed = jcl.trim();
            const payload = (trimmed.endsWith("/*") ? trimmed : trimmed + "\n/*") + "\n";
            client.write(payload, "ascii", () => {
                client.end();
                forceCloseTimer = setTimeout(() => finish(), 400);
            });
        });

        client.on("error", (err) => {
            finish(new Error(`Card reader connection failed (${config.host}:${config.cardReaderPort}): ${err.message}`));
        });

        client.on("timeout", () => {
            finish(new Error(`Card reader connection timed out after 15s`));
        });

        client.on("close", () => {
            finish();
        });
    });
}

// ─── HTTP Console Polling (Tolerant Raw TCP Socket for Node + Bun) ────────────

/**
 * Hercules TK5's built-in web server (port 8038) omits the standard
 * `HTTP/1.x 200 OK` status line and starts responses with `\nDate: ...`.
 * Node.js v22 `fetch()` (undici) rejects that with HPE_INVALID_HEADER_TOKEN.
 * Using a raw `net.Socket` HTTP client works identically on both Node and Bun.
 */
function httpHerculesRequest(
    host: string,
    port: number,
    method: "GET" | "POST",
    reqPath: string,
    body?: string,
    timeoutMs = 8000,
): Promise<{ status: number; text: string }> {
    return new Promise((resolve, reject) => {
        const socket = new net.Socket();
        const chunks: Buffer[] = [];
        let settled = false;

        const finish = (err?: Error) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            if (err) {
                reject(err);
                return;
            }
            const raw = Buffer.concat(chunks).toString("utf-8");
            // Separate headers and body if CRLFCRLF or LFLF is present
            let headerPart = "";
            let bodyPart = raw;
            const crlfIdx = raw.indexOf("\r\n\r\n");
            const lfIdx = raw.indexOf("\n\n");
            if (crlfIdx !== -1 && (lfIdx === -1 || crlfIdx < lfIdx)) {
                headerPart = raw.slice(0, crlfIdx);
                bodyPart = raw.slice(crlfIdx + 4);
            } else if (lfIdx !== -1) {
                headerPart = raw.slice(0, lfIdx);
                bodyPart = raw.slice(lfIdx + 2);
            } else {
                // TK5 sometimes sends leading \n + headers + \n<html>
                const htmlIdx = raw.search(/<(?:html|!doctype|pre|h2)/i);
                if (htmlIdx > 0) {
                    headerPart = raw.slice(0, htmlIdx);
                    bodyPart = raw.slice(htmlIdx);
                }
            }

            const statusMatch = headerPart.match(/^HTTP\/\d+\.\d+\s+(\d{3})/im);
            const status = statusMatch ? Number.parseInt(statusMatch[1]!, 10) : 200;
            resolve({ status, text: bodyPart });
        };

        socket.setTimeout(timeoutMs);

        socket.connect(port, host, () => {
            const headers = [
                `${method} ${reqPath} HTTP/1.0`,
                `Host: ${host}:${port}`,
                `Connection: close`,
            ];
            if (method === "POST" && body !== undefined) {
                const bodyBuf = Buffer.from(body, "utf-8");
                headers.push(`Content-Type: application/x-www-form-urlencoded`);
                headers.push(`Content-Length: ${bodyBuf.length}`);
                socket.write(headers.join("\r\n") + "\r\n\r\n");
                socket.write(bodyBuf);
            } else {
                socket.write(headers.join("\r\n") + "\r\n\r\n");
            }
        });

        socket.on("data", (chunk: Buffer) => chunks.push(chunk));
        socket.on("end", () => finish());
        socket.on("close", () => finish());
        socket.on("error", (err) => finish(err));
        socket.on("timeout", () => finish(new Error(`Hercules HTTP timeout after ${timeoutMs}ms`)));
    });
}

/**
 * Fetch the current system log from the Hercules HTTP console.
 * The syslog contains JES2 messages for all running and completed jobs.
 */
export async function fetchSyslog(config: MainframeConfig, maxLines?: number): Promise<string> {
    const reqPath = "/cgi-bin/tasks/syslog";
    const resp = maxLines
        ? await httpHerculesRequest(
            config.host,
            config.httpPort,
            "POST",
            reqPath,
            `msgcount=${Math.max(10, Math.min(500, Math.floor(maxLines)))}&norefresh=1`,
            8000,
        )
        : await httpHerculesRequest(
            config.host,
            config.httpPort,
            "GET",
            reqPath,
            undefined,
            8000,
        );
    if (resp.status >= 400) {
        throw new Error(
            `Syslog request failed: HTTP ${resp.status} from http://${config.host}:${config.httpPort}${reqPath}`,
        );
    }
    return resp.text;
}

/**
 * Send a Hercules or MVS operator command via the HTTP console (prefix MVS commands with `/`).
 */
export async function sendOperatorCommand(config: MainframeConfig, command: string): Promise<string> {
    const payload = `command=${encodeURIComponent(command)}&send=Send&norefresh=1`;
    const resp = await httpHerculesRequest(
        config.host,
        config.httpPort,
        "POST",
        "/cgi-bin/tasks/syslog",
        payload,
        8000,
    );
    return resp.text;
}

export interface MvsJobStatus {
    started: boolean;
    completed: boolean;
    returnCode?: number;
    hasJclError: boolean;
    isFlushed: boolean;
    hasAbend: boolean;
    abendCode?: string;
    isCancelled: boolean;
    errorDetail?: string;
}

/**
 * Query the status of a job by parsing the system log.
 * Detects JCL errors (IEF452I/IEF453I), ABENDs, FLUSH, CANCEL, and return codes.
 */
async function queryJobStatus(
    jobName: string,
    config: MainframeConfig,
): Promise<MvsJobStatus> {
    const log = await fetchSyslog(config);
    const upper = log.toUpperCase();
    const name = jobName.toUpperCase();

    // Filter lines relevant to this specific job
    const jobLines = upper.split("\n").filter((line) => line.includes(name));

    const started = jobLines.some((l) => l.includes("$HASP373") || l.includes("IEF403I")) ||
                    upper.includes(`$HASP373 ${name}`) || upper.includes(`IEF403I ${name}`);
    const completed = jobLines.some((l) => l.includes("$HASP395") || l.includes("IEF404I") || l.includes("IEF452I") || l.includes("IEF453I")) ||
                      upper.includes(`$HASP395 ${name}`) || upper.includes(`IEF404I ${name}`) || upper.includes(`IEF452I ${name}`);

    let hasJclError = false;
    let isFlushed = false;
    let hasAbend = false;
    let abendCode: string | undefined;
    let isCancelled = false;
    let errorDetail: string | undefined;
    let returnCode: number | undefined;

    // Check for JCL / Converter / Allocation errors in job-specific lines
    if (
        jobLines.some((l) => l.includes("IEF452I") || l.includes("IEF453I") || l.includes("JCL ERROR") || l.includes("RAKF0005")) ||
        upper.includes(`IEF452I ${name}`) ||
        upper.includes(`IEF453I ${name}`)
    ) {
        hasJclError = true;
        errorDetail = "MVS JCL Error: Job failed during JCL parsing or dataset/device allocation (IEF452I/IEF453I)";
    }

    // Check for Cancellation
    if (jobLines.some((l) => l.includes("IEF251I") || l.includes("JOB CANCELLED"))) {
        isCancelled = true;
        errorDetail = "MVS Job Cancelled by operator or system";
    }

    // Check for Step Flush
    if (jobLines.some((l) => l.includes("*FLUSH*"))) {
        isFlushed = true;
        if (!errorDetail) {
            errorDetail = "MVS Step Flushed: Prior condition code or allocation failure caused step flush";
        }
    }

    // Check for ABEND in job-specific lines
    const abendLine = jobLines.find((l) => l.includes("ABEND") || l.includes("IEF450I"));
    if (abendLine) {
        hasAbend = true;
        const abendMatch = abendLine.match(/AB(?:END)?(?:\s*=\s*|\s+)?([US][0-9A-F]{3,4})/i) ||
                           abendLine.match(/([US][0-9A-F]{3,4})/);
        abendCode = abendMatch ? abendMatch[1] : undefined;
        errorDetail = `MVS ABEND${abendCode ? ` (${abendCode})` : ""}: Program terminated abnormally`;
    }

    // Check for Return Code in job lines: e.g. "NAME STEP01 PROG RC= 0000" or "NAME ... RC=0000"
    for (const line of jobLines) {
        const rcMatch = line.match(/RC\s*=\s*(\d{1,4})/);
        if (rcMatch && rcMatch[1]) {
            returnCode = parseInt(rcMatch[1], 10);
        }
    }

    // Fallback: check across log for this job's RC if not found in isolated lines
    if (returnCode === undefined) {
        const rcRegex = new RegExp(`${name}[\\s\\S]*?RC\\s*=\\s*(\\d{1,4})`, "g");
        const matches = [...upper.matchAll(rcRegex)];
        if (matches.length > 0) {
            const lastMatch = matches[matches.length - 1];
            if (lastMatch && lastMatch[1]) {
                returnCode = parseInt(lastMatch[1], 10);
            }
        }
    }

    // If job ended normally (IEF404I or $HASP395) and had no RC explicitly found (e.g. IEFBR14) and no errors:
    if (returnCode === undefined && (jobLines.some((l) => l.includes("IEF404I") || l.includes("$HASP395")) || upper.includes(`IEF404I ${name}`)) && !hasJclError && !hasAbend && !isFlushed && !isCancelled) {
        returnCode = 0;
    }

    return {
        started,
        completed,
        returnCode,
        hasJclError,
        isFlushed,
        hasAbend,
        abendCode,
        isCancelled,
        errorDetail,
    };
}

/**
 * Poll Hercules until a job completes or the timeout / abortSignal is reached.
 */
export async function pollJobUntilComplete(
    jobName: string,
    config: MainframeConfig,
    onProgress?: (attempt: number, maxAttempts: number, status: string) => void,
    abortSignal?: AbortSignal,
): Promise<JobResult> {
    const { pollMaxAttempts, pollIntervalMs } = config;

    for (let attempt = 1; attempt <= pollMaxAttempts; attempt++) {
        if (abortSignal?.aborted) {
            return {
                success: false,
                jobName,
                error: `Job '${jobName}' polling aborted due to time limit`,
                attempts: attempt - 1,
                totalTimeMs: (attempt - 1) * pollIntervalMs,
            };
        }

        let status: MvsJobStatus;

        try {
            status = await queryJobStatus(jobName, config);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            onProgress?.(attempt, pollMaxAttempts, `poll error: ${msg}`);

            if (attempt === pollMaxAttempts) {
                return {
                    success: false,
                    jobName,
                    error: `Syslog polling failed: ${msg}`,
                    attempts: attempt,
                    totalTimeMs: attempt * pollIntervalMs,
                };
            }

            await sleep(pollIntervalMs, abortSignal);
            continue;
        }

        const statusStr = status.completed
            ? (status.hasJclError
                ? "FAILED (JCL ERROR)"
                : status.hasAbend
                ? `FAILED (ABEND ${status.abendCode || ""})`
                : status.isCancelled
                ? "CANCELLED"
                : status.isFlushed
                ? "FLUSHED"
                : `COMPLETE (RC=${status.returnCode ?? "?"})`)
            : status.started
            ? "RUNNING"
            : "WAITING";

        onProgress?.(attempt, pollMaxAttempts, statusStr);

        if (status.completed) {
            const isSuccess = !status.hasJclError &&
                !status.hasAbend &&
                !status.isCancelled &&
                !status.isFlushed &&
                (status.returnCode !== undefined && status.returnCode <= 4);

            return {
                success: isSuccess,
                jobName,
                returnCode: status.returnCode,
                error: isSuccess ? undefined : (status.errorDetail || `Job ended with RC=${status.returnCode ?? "UNKNOWN"}`),
                attempts: attempt,
                totalTimeMs: attempt * pollIntervalMs,
            };
        }

        await sleep(pollIntervalMs, abortSignal);
    }

    return {
        success: false,
        jobName,
        error: `Job '${jobName}' did not complete within ${pollMaxAttempts} attempts (${(pollMaxAttempts * pollIntervalMs) / 1000}s)`,
        attempts: pollMaxAttempts,
        totalTimeMs: pollMaxAttempts * pollIntervalMs,
    };
}

/**
 * Retrieve SYSOUT from the system log or Hercules printer file for a specific job.
 */
export async function getJobSysout(
    jobName: string,
    config: MainframeConfig,
): Promise<string> {
    const name = jobName.toUpperCase();

    // 1. Check local printer file if available (contains true dataset listings)
    if (config.printerPath && fs.existsSync(config.printerPath)) {
        try {
            const prtContent = await fs.promises.readFile(config.printerPath, "utf-8");
            const prtUpper = prtContent.toUpperCase();
            if (prtUpper.includes(name)) {
                const firstIdx = prtUpper.indexOf(name);
                const lastIdx = prtUpper.lastIndexOf(name);
                // Expand backward to find job start banner
                const startSearch = prtUpper.slice(0, firstIdx);
                const startBanner = startSearch.lastIndexOf("START");
                const jobStart = startBanner !== -1 ? startBanner : Math.max(0, firstIdx - 200);
                const jobEnd = Math.min(prtContent.length, lastIdx + 300);
                const slice = prtContent.slice(jobStart, jobEnd);
                const lines = slice.split("\n").filter((l) => l.trim().length > 0);
                if (lines.length > 5) {
                    return lines.join("\n");
                }
            }
        } catch {
            // fallback to syslog
        }
    }

    // 2. Syslog extraction
    const log = await fetchSyslog(config);
    const lines = log.split("\n");

    const output: string[] = [];
    let inJob = false;

    for (const line of lines) {
        const upper = line.toUpperCase();
        if (upper.includes(`$HASP373 ${name}`) || upper.includes(`$HASP100 ${name}`)) {
            inJob = true;
        }
        if (inJob) {
            output.push(line);
        }
        if (upper.includes(`$HASP395 ${name}`)) {
            break;
        }
    }

    return output.join("\n");
}

// ─── Connectivity Check ───────────────────────────────────────────────────────

/**
 * Check if the Hercules card reader (port 3505) is reachable.
 * Returns true if connection succeeds within 3 seconds.
 */
export function checkCardReaderReachable(config: MainframeConfig): Promise<boolean> {
    return new Promise((resolve) => {
        const client = new net.Socket();
        client.setTimeout(3000);

        client.connect(config.cardReaderPort, config.host, () => {
            client.destroy();
            resolve(true);
        });

        client.on("error", () => resolve(false));
        client.on("timeout", () => {
            client.destroy();
            resolve(false);
        });
    });
}

/**
 * Check if the Hercules HTTP console (port 8038) is reachable.
 */
export async function checkHttpConsoleReachable(config: MainframeConfig): Promise<boolean> {
    try {
        const resp = await httpHerculesRequest(config.host, config.httpPort, "GET", "/", undefined, 3000);
        return resp.status < 500;
    } catch {
        return false;
    }
}

/**
 * Full connectivity check — tests both ports.
 */
export async function checkHerculesConnectivity(config: MainframeConfig): Promise<{
    cardReader: boolean;
    httpConsole: boolean;
    online: boolean;
}> {
    if (config.mode === "simulated") {
        return {
            cardReader: false,
            httpConsole: false,
            online: false,
        };
    }

    const [cardReader, httpConsole] = await Promise.all([
        checkCardReaderReachable(config),
        checkHttpConsoleReachable(config),
    ]);

    return {
        cardReader,
        httpConsole,
        online: cardReader && httpConsole,
    };
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            resolve();
        };
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}
