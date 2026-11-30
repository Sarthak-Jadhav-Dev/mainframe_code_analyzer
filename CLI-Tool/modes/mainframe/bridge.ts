/**
 * Mainframe 3270 TSO Panel Bridge Daemon
 * --------------------------------------
 * Connects an interactive MVS 3270 BREXX Full-Screen Panel (`HERC01.EXEC(INSPANEL)`)
 * to Inspectra's full Node/Bun execution engine (Codebase Audit, Assignment Audit,
 * VSAM Database History, and TK5 Status).
 *
 * Bidirectional IPC Architecture (100% live MVS TK5 native):
 *   - MVS 3270 TSO -> PC Bridge : `CALL WTO('INSPREQ:<ID>:...')` read via port 8038 syslog
 *   - PC Bridge -> MVS 3270 TSO : JCL `IEBGENER` uploads 80-col report into `<PREFIX>.INSP.OUT`
 */

import fs from "node:fs";
import path from "node:path";
import chalk from "chalk";
import { select, isCancel } from "@clack/prompts";
import { getConfig } from "../../config/settings.ts";
import { defaultMainframeConfig, type MainframeConfig } from "./types.ts";
import {
    checkHerculesConnectivity,
    fetchSyslog,
    pollJobUntilComplete,
    sendOperatorCommand,
    submitJcl,
} from "./hercules-client.ts";
import { scanRepository } from "./scanner.ts";
import {
    buildSimulatedReport,
    recordCodebaseExecutionToVsam,
    runAiJudgmentPass,
    runHerculesPipeline,
} from "./orcharstrator.ts";
import { executeAssignmentAuditPipeline } from "./assignment/orchestrator.ts";
import { getRecordById, queryRecords } from "./database/index.ts";
import { ICONS } from "../../terminal_ui/icons.ts";

const CYAN = chalk.hex("#00d4ff");
const PURPLE = chalk.hex("#a855f7");
const GREEN = chalk.hex("#4ade80");
const YELLOW = chalk.hex("#facc15");
const RED = chalk.hex("#f87171");
const DIM = chalk.dim;
const BOLD = chalk.bold;

// ─── Types & Protocol Helpers ─────────────────────────────────────────────────

export type BridgeCommand = "CODE" | "ASGN" | "HIST" | "STAT";

export interface ParsedBridgeRequest {
    reqId: string;
    command: BridgeCommand;
    extra: string;
    totalChunks: number;
    pathArg: string;
    secondArg: string;
}

interface PendingFrames {
    command?: BridgeCommand;
    extra: string;
    totalChunks?: number;
    hasEnd: boolean;
    chunks: Map<number, string>;
    firstSeenMs: number;
}

/** Decode HTML entities and strip markup from Hercules port 8038 syslog response. */
export function normalizeSyslogText(rawHtml: string): string {
    const preMatch = rawHtml.match(/<PRE>([\s\S]*?)<\/PRE>/i);
    const body = preMatch ? preMatch[1]! : rawHtml;
    return body
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
}

/**
 * Extract all `INSPREQ:...` request IDs currently visible in syslog
 * (used at daemon startup to avoid replaying historical requests).
 */
export function collectSyslogReqIds(rawHtml: string): string[] {
    const clean = normalizeSyslogText(rawHtml);
    const ids = new Set<string>();
    const re = /INSPREQ:([A-Z0-9]+):(?:START|D|END):/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(clean)) !== null) {
        ids.add(match[1]!.toUpperCase());
    }
    return [...ids];
}

const EBCDIC_037_MAP: Record<number, string> = {
    0x0a: "\n", 0x15: "\n", 0x25: "\n",
    0x40: " ",  0x4a: "[",  0x4b: ".",  0x4c: "<",  0x4d: "(",  0x4e: "+",  0x4f: "|",
    0x50: "&",  0x5a: "!",  0x5b: "$",  0x5c: "*",  0x5d: ")",  0x5e: ";",  0x5f: "^",
    0x60: "-",  0x61: "/",  0x6a: "|",  0x6b: ",",  0x6c: "%",  0x6d: "_",  0x6e: ">",  0x6f: "?",
    0x79: "`",  0x7a: ":",  0x7b: "#",  0x7c: "@",  0x7d: "'",  0x7e: "=",  0x7f: '"',
    0x81: "a",  0x82: "b",  0x83: "c",  0x84: "d",  0x85: "e",  0x86: "f",  0x87: "g",  0x88: "h",  0x89: "i",
    0x91: "j",  0x92: "k",  0x93: "l",  0x94: "m",  0x95: "n",  0x96: "o",  0x97: "p",  0x98: "q",  0x99: "r",
    0xa1: "~",  0xa2: "s",  0xa3: "t",  0xa4: "u",  0xa5: "v",  0xa6: "w",  0xa7: "x",  0xa8: "y",  0xa9: "z",
    0xad: "[",  0xbd: "]",  0xc0: "{",  0xd0: "}",  0xe0: "\\",
    0xc1: "A",  0xc2: "B",  0xc3: "C",  0xc4: "D",  0xc5: "E",  0xc6: "F",  0xc7: "G",  0xc8: "H",  0xc9: "I",
    0xd1: "J",  0xd2: "K",  0xd3: "L",  0xd4: "M",  0xd5: "N",  0xd6: "O",  0xd7: "P",  0xd8: "Q",  0xd9: "R",
    0xe2: "S",  0xe3: "T",  0xe4: "U",  0xe5: "V",  0xe6: "W",  0xe7: "X",  0xe8: "Y",  0xe9: "Z",
    0xf0: "0",  0xf1: "1",  0xf2: "2",  0xf3: "3",  0xf4: "4",  0xf5: "5",  0xf6: "6",  0xf7: "7",  0xf8: "8",  0xf9: "9",
};

/** Decode MVS REXX `C2X(...)` EBCDIC hex string cleanly back into ASCII/UTF-8 text. */
export function decodeEbcdicPayloadHex(hex: string): string {
    const clean = hex.replace(/[^0-9A-Fa-f]/g, "");
    const even = clean.length % 2 === 0 ? clean : clean.slice(0, -1);
    const buf = Buffer.from(even, "hex");
    let out = "";
    for (const byte of buf) {
        if (byte in EBCDIC_037_MAP) {
            out += EBCDIC_037_MAP[byte]!;
        } else if (byte >= 0x20 && byte <= 0x7e) {
            out += String.fromCharCode(byte);
        } else {
            out += " ";
        }
    }
    return out;
}

/**
 * Stateful frame assembler across syslog polls.
 * Supports chunked hex payloads (`C2X`) split across multiple MVS WTO console lines.
 */
export class SyslogRequestAssembler {
    private pending = new Map<string, PendingFrames>();
    public readonly handled = new Set<string>();

    seedHandled(reqIds: string[]): void {
        for (const id of reqIds) {
            this.handled.add(id.toUpperCase());
        }
    }

    ingest(rawHtml: string, nowMs: number = Date.now()): ParsedBridgeRequest[] {
        const clean = normalizeSyslogText(rawHtml);
        const lines = clean.split(/\r?\n/);

        for (const line of lines) {
            const idx = line.indexOf("INSPREQ:");
            if (idx === -1) continue;
            const payload = line.slice(idx).trim();
            const parts = payload.split(":");
            if (parts.length < 4) continue;

            const reqId = (parts[1] || "").trim().toUpperCase();
            const kind = (parts[2] || "").trim().toUpperCase();
            if (!reqId || this.handled.has(reqId)) continue;

            let entry = this.pending.get(reqId);
            if (!entry) {
                entry = {
                    extra: "",
                    hasEnd: false,
                    chunks: new Map<number, string>(),
                    firstSeenMs: nowMs,
                };
                this.pending.set(reqId, entry);
            }

            if (kind === "START" && parts.length >= 6) {
                const cmd = (parts[3] || "").trim().toUpperCase();
                if (cmd === "CODE" || cmd === "ASGN" || cmd === "HIST" || cmd === "STAT") {
                    entry.command = cmd;
                }
                entry.extra = (parts[4] || "").trim();
                const declared = Number.parseInt(parts[5] || "1", 10);
                if (Number.isFinite(declared) && declared > 0) {
                    entry.totalChunks = declared;
                }
            } else if (kind === "D" && parts.length >= 5) {
                const seq = Number.parseInt(parts[3] || "0", 10);
                const hex = (parts.slice(4).join("") || "").trim().replace(/[^0-9A-Fa-f]/g, "");
                if (Number.isFinite(seq) && seq >= 1) {
                    entry.chunks.set(seq, hex);
                }
            } else if (kind === "END") {
                entry.hasEnd = true;
                const endTotal = Number.parseInt(parts[3] || "0", 10);
                if (Number.isFinite(endTotal) && endTotal > 0 && !entry.totalChunks) {
                    entry.totalChunks = endTotal;
                }
            }
        }

        const ready: ParsedBridgeRequest[] = [];
        for (const [reqId, entry] of this.pending.entries()) {
            if (!entry.command || !entry.hasEnd || !entry.totalChunks) {
                if (nowMs - entry.firstSeenMs > 120_000) {
                    this.pending.delete(reqId);
                }
                continue;
            }

            let allPresent = true;
            const hexSegments: string[] = [];
            for (let i = 1; i <= entry.totalChunks; i++) {
                const seg = entry.chunks.get(i);
                if (seg === undefined) {
                    allPresent = false;
                    break;
                }
                hexSegments.push(seg);
            }
            if (!allPresent) continue;

            const hexAll = hexSegments.join("");
            const decoded = decodeEbcdicPayloadHex(hexAll);
            const nlIdx = decoded.indexOf("\n");
            const pathArg = (nlIdx === -1 ? decoded : decoded.slice(0, nlIdx)).trim();
            const secondArg = (nlIdx === -1 ? "" : decoded.slice(nlIdx + 1)).trim();

            this.handled.add(reqId);
            this.pending.delete(reqId);
            ready.push({
                reqId,
                command: entry.command,
                extra: entry.extra,
                totalChunks: entry.totalChunks,
                pathArg,
                secondArg,
            });
        }

        return ready;
    }
}

// ─── Embedded INSPANEL.rexx Source & JCL Installer ────────────────────────────

const EMBEDDED_INSPANEL_REXX = `/* REXX */
/*==================================================================*/
/* INSPANEL - INSPECTRA ISPF-STYLE TSO PANEL FOR HERCULES TK5       */
/* RUN FROM TSO 3270:  RX 'HERC01.EXEC(INSPANEL)'                    */
/* IPC CHANNEL: MVS WTO CONSOLE -> PC BRIDGE -> HERC01.INSP.OUT     */
/*==================================================================*/
PARSE UPPER ARG cliarg
IF STRIP(cliarg) = 'CHECK' THEN DO
   SAY 'INSPANEL SYNTAX OK'
   EXIT 0
END

CALL IMPORT FSSAPI
ADDRESS FSS

reqseq = 0
p_opt = ''
p_path1 = ''
p_path2 = ''
p_arg1 = ''
p_arg2 = ''
p_vkey = ''
outdsn = "'"USERID()".INSP.OUT'"
lastmsg = 'Ready - Choose Option 1-5 and press ENTER.'

DO FOREVER
   ADDRESS FSS
   CALL DRAW_PANEL
   ADDRESS FSS
   rkey = FSSREFRESH()
   p_opt   = STRIP(FSSFGET('OPT'))
   p_path1 = STRIP(FSSFGET('PATH1'), 'T')
   p_path2 = STRIP(FSSFGET('PATH2'), 'T')
   p_arg1  = STRIP(FSSFGET('ARG1'), 'T')
   p_arg2  = STRIP(FSSFGET('ARG2'), 'T')
   p_vkey  = STRIP(FSSFGET('VKEY'))

   IF rkey = #PFK03 THEN DO
      CALL FSSCLOSE
      EXIT 0
   END
   IF rkey = #PFK15 THEN DO
      CALL FSSCLOSE
      EXIT 0
   END

   IF rkey = #PFK12 THEN DO
      p_opt = ''
      p_path1 = ''
      p_path2 = ''
      p_arg1 = ''
      p_arg2 = ''
      p_vkey = ''
      lastmsg = 'Input fields cleared.'
      ITERATE
   END

   IF rkey = #PFK01 THEN DO
      CALL SHOW_HELP
      ITERATE
   END

   IF rkey = #PFK05 THEN DO
      CALL BROWSE_OUT
      ITERATE
   END

   IF rkey <> #ENTER THEN ITERATE

   cmdopt = TRANSLATE(STRIP(p_opt))
   IF cmdopt = 'X' THEN DO
      CALL FSSCLOSE
      EXIT 0
   END
   IF cmdopt = 'EXIT' THEN DO
      CALL FSSCLOSE
      EXIT 0
   END

   IF cmdopt = '5' THEN DO
      CALL BROWSE_OUT
      ITERATE
   END

   fullpath = STRIP(p_path1''p_path2)
   fullarg  = STRIP(p_arg1''p_arg2)

   IF cmdopt = '1' THEN DO
      IF fullpath = '' THEN fullpath = '.'
      CALL SEND_BRIDGE 'CODE', 'N', fullpath, fullarg, 60
      ITERATE
   END

   IF cmdopt = '2' THEN DO
      IF fullpath = '' THEN DO
         lastmsg = 'ERROR: Enter Assignment path in TARGET PATH.'
         CALL FSSZERRSM 'Enter TARGET PATH'
         ITERATE
      END
      IF fullarg = '' THEN fullarg = 'Evaluate coding assignment'
      CALL SEND_BRIDGE 'ASGN', 'N', fullpath, fullarg, 80
      ITERATE
   END

   IF cmdopt = '3' THEN DO
      CALL SEND_BRIDGE 'HIST', p_vkey, 'HISTORY', '', 20
      ITERATE
   END

   IF cmdopt = '4' THEN DO
      CALL SEND_BRIDGE 'STAT', '', 'PING', '', 15
      ITERATE
   END

   lastmsg = 'Invalid Option "'cmdopt'". Valid: 1, 2, 3, 4, 5, X.'
   CALL FSSZERRSM 'Invalid Option'
END

EXIT 0

DRAW_PANEL:
   ADDRESS FSS
   CALL FSSINIT
   "RESET"

   CALL FSSTITLE 'INSPECTRA MAINFRAME PANEL (TK5 3270)', #WHITE+#PROT

   CALL FSSTEXT 'OPTION  ===>', 2, 2, , #GREEN+#PROT
   CALL FSSFIELD 'OPT', 2, 16, 10, #HI+#YELLOW+#USCORE
   CALL FSSTEXT 'USER: 'USERID()'   MODE: TK5', 2, 48, , #TURQ+#PROT

   CALL FSSTEXT LEFT(lastmsg, 74), 3, 2, , #YELLOW+#PROT

   m = '1  CODEBASE   - Audit Repo (JCL SORT/COBOL/REXX)'
   CALL FSSTEXT m, 5, 4, , #WHITE+#PROT
   m = '2  ASSIGNMENT - Evaluate PDF/DOCX vs Problem'
   CALL FSSTEXT m, 6, 4, , #WHITE+#PROT
   m = '3  HISTORY    - Query VSAM History (AUDIT.HIST.KSDS)'
   CALL FSSTEXT m, 7, 4, , #WHITE+#PROT
   m = '4  STATUS     - Ping Inspectra PC Bridge Daemon'
   CALL FSSTEXT m, 8, 4, , #WHITE+#PROT
   m = '5  VIEW LAST  - Browse 'outdsn' Last Report'
   CALL FSSTEXT m, 9, 4, , #WHITE+#PROT
   m = 'X  EXIT       - Terminate Panel Session'
   CALL FSSTEXT m, 10, 4, , #WHITE+#PROT

   m = '--- PARAMETERS (PC paths/prompts preserved) ---'
   CALL FSSTEXT m, 12, 2, , #TURQ+#PROT

   CALL FSSTEXT 'TARGET PATH (1) =>', 13, 2, , #GREEN+#PROT
   CALL FSSFIELD 'PATH1', 13, 22, 55, #HI+#YELLOW+#USCORE

   CALL FSSTEXT 'TARGET PATH (2) =>', 14, 2, , #GREEN+#PROT
   CALL FSSFIELD 'PATH2', 14, 22, 55, #HI+#YELLOW+#USCORE

   CALL FSSTEXT 'SCOPE/PROBLEM 1 =>', 15, 2, , #GREEN+#PROT
   CALL FSSFIELD 'ARG1', 15, 22, 55, #HI+#YELLOW+#USCORE

   CALL FSSTEXT 'SCOPE/PROBLEM 2 =>', 16, 2, , #GREEN+#PROT
   CALL FSSFIELD 'ARG2', 16, 22, 55, #HI+#YELLOW+#USCORE

   CALL FSSTEXT 'VSAM KEY        =>', 17, 2, , #GREEN+#PROT
   CALL FSSFIELD 'VKEY', 17, 22, 30, #HI+#YELLOW+#USCORE

   m = 'IPC: TSO WTO Console -> inspectra bridge -> 'outdsn
   CALL FSSTEXT m, 19, 2, , #BLUE+#PROT
   m = 'TIP: Start "inspectra bridge" on PC before Opt 1-4.'
   CALL FSSTEXT m, 20, 2, , #BLUE+#PROT
   m = 'ENTER=Run  PF1=Help  PF3=Exit  PF5=View  PF12=Clear'
   CALL FSSTEXT m, 22, 2, , #TURQ+#PROT

   CALL FSSFSET 'OPT', p_opt
   CALL FSSFSET 'PATH1', p_path1
   CALL FSSFSET 'PATH2', p_path2
   CALL FSSFSET 'ARG1', p_arg1
   CALL FSSFSET 'ARG2', p_arg2
   CALL FSSFSET 'VKEY', p_vkey
   CALL FSSCURSOR 'OPT'
RETURN

SEND_BRIDGE:
   PARSE ARG bcmd, bextra, bpath, barg, maxpolls

   reqseq = reqseq + 1
   reqid = 'R'RIGHT(TIME('S'), 5, '0')''RIGHT(reqseq, 2, '0')
   rawpay = bpath''D2C(10)''barg
   hexpay = C2X(rawpay)
   csize = 48
   plen = LENGTH(hexpay)
   IF plen = 0 THEN nch = 1
   ELSE nch = (plen + csize - 1) % csize

   extraClean = TRANSLATE(STRIP(bextra), '_', ':')
   CALL WTO 'INSPREQ:'reqid':START:'bcmd':'extraClean':'nch
   IF plen = 0 THEN DO
      CALL WTO 'INSPREQ:'reqid':D:1:0A'
   END
   ELSE DO
      DO ci = 1 TO nch
         pos1 = (ci - 1) * csize + 1
         chunk = SUBSTR(hexpay, pos1, csize)
         CALL WTO 'INSPREQ:'reqid':D:'ci':'chunk
      END
   END
   CALL WTO 'INSPREQ:'reqid':END:'nch

   got = 0
   DO p = 1 TO maxpolls
      CALL WAIT 1500
      fh = OPEN(outdsn, 'RT')
      IF fh >= 0 THEN DO
         line1 = READ(fh)
         CALL CLOSE fh
         IF ABBREV(line1, 'INSPDONE:'reqid':') THEN DO
            got = 1
            LEAVE
         END
      END
   END

   IF got = 1 THEN DO
      CALL WAIT 300
      CALL BROWSE_OUT
      lastmsg = 'Completed 'bcmd' ('reqid') - viewed 'outdsn
   END
   ELSE DO
      lastmsg = 'Timeout 'reqid': Start "inspectra bridge" on PC.'
   END
RETURN

BROWSE_OUT:
   DROP BUFFER.
   BUFFER. = ''
   BUFFER.0 = 0
   fh = OPEN(outdsn, 'RT')
   IF fh < 0 THEN DO
      lastmsg = 'Output dataset 'outdsn' not found yet.'
      CALL FSSZERRSM 'No Output Yet'
      RETURN
   END
   cnt = 0
   DO UNTIL EOF(fh)
      ln = READ(fh)
      IF ln = '' & EOF(fh) THEN LEAVE
      cnt = cnt + 1
      BUFFER.cnt = LEFT(ln, 79)
   END
   CALL CLOSE fh
   IF cnt = 0 THEN DO
      cnt = 1
      BUFFER.1 = '(Output dataset is empty)'
   END
   BUFFER.0 = cnt

   _screen.TopRow = 1
   _screen.footer = 'PF7=Up  PF8=Down  PF10/11=Left/Right  PF3=Back'
   _screen.message = 1
   h1 = LEFT('INSPECTRA REPORT ('outdsn') - 'cnt' LINES', 72)
   CALL FMTLIST 0, '', h1, COPIES('-', 72), 'INSP'
   lastmsg = 'Returned from output viewer ('cnt' lines).'
RETURN

SHOW_HELP:
   ADDRESS FSS
   CALL FSSINIT
   "RESET"
   CALL FSSTITLE 'INSPECTRA TSO PANEL HELP', #WHITE+#PROT
   m = '1 CODEBASE  : Enter PC repo path in TARGET PATH.'
   CALL FSSTEXT m, 4, 2, , #GREEN+#PROT
   m = '  Optional  : SCOPE/PROBLEM subfolder inside repo.'
   CALL FSSTEXT m, 5, 2, , #WHITE+#PROT
   m = '2 ASSIGNMENT: Enter local PDF/DOCX file path.'
   CALL FSSTEXT m, 7, 2, , #GREEN+#PROT
   m = '  Optional  : SCOPE/PROBLEM for assignment prompt.'
   CALL FSSTEXT m, 8, 2, , #WHITE+#PROT
   m = '3 HISTORY   : Query VSAM DB (optional VSAM KEY).'
   CALL FSSTEXT m, 10, 2, , #GREEN+#PROT
   m = '4 STATUS    : Verify live PC bridge & TK5 telemetry.'
   CALL FSSTEXT m, 12, 2, , #GREEN+#PROT
   m = '5 VIEW LAST : Re-open last report saved in 'outdsn'.'
   CALL FSSTEXT m, 14, 2, , #GREEN+#PROT
   m = 'Press ENTER or PF3 to return to panel.'
   CALL FSSTEXT m, 20, 2, , #YELLOW+#PROT
   CALL FSSREFRESH()
   lastmsg = 'Help viewed.'
RETURN`;

function getInspanelSource(): string {
    const candidates = [
        path.resolve(process.cwd(), "Mainframe-Programs", "INSPANEL.rexx"),
        path.resolve(process.cwd(), "..", "Mainframe-Programs", "INSPANEL.rexx"),
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            const raw = fs.readFileSync(candidate, "utf-8").trim();
            const safe = raw.split(/\r?\n/).map((l) => l.slice(0, 72)).join("\n");
            return safe;
        }
    }
    return EMBEDDED_INSPANEL_REXX;
}

/** Build JCL to install `<PREFIX>.EXEC(INSPANEL)`, seed `<PREFIX>.INSP.OUT`, and syntax check it. */
export function buildPanelInstallJcl(config: MainframeConfig): { jobName: string; jcl: string } {
    const jobName = `IPNL${String(Date.now()).slice(-4)}`;
    const prefix = (config.datasetPrefix || "HERC01").toUpperCase();
    const outDsn = `${prefix}.INSP.OUT`;
    const execDsn = `${prefix}.EXEC(INSPANEL)`;
    const jcl = [
        `//${jobName} JOB (ACCT),'INST-INSPANEL',`,
        `//         CLASS=A,MSGCLASS=A,USER=${config.user},PASSWORD=${config.password}`,
        `//* INSTALLS INSPECTRA TSO 3270 PANEL & SEED DATASET`,
        `//DELOUT   EXEC PGM=IEFBR14`,
        `//D1       DD DSN=${outDsn},DISP=(MOD,DELETE,DELETE),`,
        `//            UNIT=3390,SPACE=(TRK,1)`,
        `//MKOUT    EXEC PGM=IEBGENER`,
        `//SYSPRINT DD SYSOUT=A`,
        `//SYSIN    DD DUMMY`,
        `//SYSUT2   DD DSN=${outDsn},DISP=(NEW,CATLG,DELETE),`,
        `//            UNIT=3390,SPACE=(TRK,(5,5)),`,
        `//            DCB=(RECFM=FB,LRECL=80,BLKSIZE=3120)`,
        `//SYSUT1   DD DATA,DLM=$$`,
        `INSPDONE:INIT:READY:INSPECTRA TSO PANEL INITIALIZED`,
        `========================================================================`,
        `        INSPECTRA TSO/3270 PANEL - READY FOR PC BRIDGE REQUESTS         `,
        `========================================================================`,
        `Start "inspectra bridge" on PC, then use Options 1-4 from INSPANEL.`,
        `$$`,
        `//LDPANEL  EXEC PGM=IEBGENER`,
        `//SYSPRINT DD SYSOUT=A`,
        `//SYSIN    DD DUMMY`,
        `//SYSUT2   DD DSN=${execDsn},DISP=SHR`,
        `//SYSUT1   DD DATA,DLM=$$`,
        getInspanelSource(),
        `$$`,
        `//CHKPNL   EXEC PGM=IKJEFT01,REGION=8192K`,
        `//SYSTSPRT DD SYSOUT=A`,
        `//RXLIB    DD DSN=BREXX.V2R5M3.RXLIB,DISP=SHR`,
        `//SYSTSIN  DD *`,
        `  RX '${execDsn}' 'CHECK'`,
        `/*`,
    ].join("\n") + "\n";
    return { jobName, jcl };
}

export async function installTsoPanelToTk5(config: MainframeConfig): Promise<{ success: boolean; jobName: string; detail: string }> {
    const { jobName, jcl } = buildPanelInstallJcl(config);
    await submitJcl(jcl, config);
    const res = await pollJobUntilComplete(jobName, {
        ...config,
        pollIntervalMs: 1200,
        pollMaxAttempts: Math.max(15, config.pollMaxAttempts),
    });
    return {
        success: res.success,
        jobName,
        detail: res.success
            ? `Installed ${config.datasetPrefix}.EXEC(INSPANEL) & ${config.datasetPrefix}.INSP.OUT (RC=0000)`
            : res.error || `Return code RC=${res.returnCode}`,
    };
}

// ─── 80-Column Formatter & MVS Uploader ───────────────────────────────────────

/** Format arbitrary multi-line report content into clean <=80-column MVS card records. */
export function formatLinesFor80Col(rawLines: string[]): string[] {
    const out: string[] = [];
    for (const raw of rawLines) {
        const clean = raw.replace(/\r/g, "").replace(/\t/g, "  ");
        if (clean.length <= 78) {
            out.push(clean.padEnd(80, " ").slice(0, 80));
            continue;
        }
        // Word-wrap long lines to 76 chars cleanly
        let remaining = clean;
        while (remaining.length > 76) {
            let cut = remaining.lastIndexOf(" ", 76);
            if (cut < 25) cut = 76;
            out.push(remaining.slice(0, cut).trimEnd().padEnd(80, " ").slice(0, 80));
            remaining = "  " + remaining.slice(cut).trimStart();
        }
        if (remaining.trim()) {
            out.push(remaining.padEnd(80, " ").slice(0, 80));
        }
    }
    return out;
}

/** Upload completed 80-column output lines into `<PREFIX>.INSP.OUT` on MVS TK5. */
export async function uploadBridgeOutput(
    reqId: string,
    status: "OK" | "ERROR",
    tag: string,
    bodyLines: string[],
    config: MainframeConfig,
): Promise<{ success: boolean; jobName: string; returnCode?: number; error?: string }> {
    const outDsn = `${(config.datasetPrefix || "HERC01").toUpperCase()}.INSP.OUT`;
    const jobName = `IOUT${String(Date.now()).slice(-4)}`;
    const headerLine = `INSPDONE:${reqId}:${status}:${tag}`.slice(0, 80).padEnd(80, " ");
    const safeLines = formatLinesFor80Col(bodyLines).map((l) => (l.startsWith("$$") ? " " + l.slice(1, 79) : l));

    const jcl = [
        `//${jobName} JOB (ACCT),'INSP-OUT',`,
        `//         CLASS=A,MSGCLASS=A,USER=${config.user},PASSWORD=${config.password}`,
        `//STEP1    EXEC PGM=IEFBR14`,
        `//DELOUT   DD DSN=${outDsn},DISP=(MOD,DELETE,DELETE),`,
        `//            UNIT=3390,SPACE=(TRK,1)`,
        `//STEP2    EXEC PGM=IEBGENER`,
        `//SYSPRINT DD SYSOUT=A`,
        `//SYSIN    DD DUMMY`,
        `//SYSUT2   DD DSN=${outDsn},DISP=(NEW,CATLG,DELETE),`,
        `//            UNIT=3390,SPACE=(TRK,(10,10)),`,
        `//            DCB=(RECFM=FB,LRECL=80,BLKSIZE=3120)`,
        `//SYSUT1   DD DATA,DLM=$$`,
        headerLine,
        ...safeLines,
        `$$`,
    ].join("\n") + "\n";

    await submitJcl(jcl, config);
    let res = await pollJobUntilComplete(jobName, {
        ...config,
        pollIntervalMs: 1000,
        pollMaxAttempts: 10,
    });

    // If Hercules card reader 000C was stuck (HHC01038E), reset 000C and retry once
    if (!res.success && res.error?.includes("did not complete")) {
        try {
            const log = await fetchSyslog(config);
            if (log.includes("HHC01038E") || !log.toUpperCase().includes(jobName)) {
                await sendOperatorCommand(config, "devinit 000c");
                await new Promise((r) => setTimeout(r, 1000));
                await submitJcl(jcl, config);
                res = await pollJobUntilComplete(jobName, {
                    ...config,
                    pollIntervalMs: 1000,
                    pollMaxAttempts: Math.max(15, config.pollMaxAttempts),
                });
            }
        } catch {
            // Fall through with original failure
        }
    }

    return {
        success: res.success,
        jobName,
        returnCode: res.returnCode,
        error: res.error,
    };
}

// ─── Request Execution Handlers ───────────────────────────────────────────────

function resolveTargetPath(raw: string, fallbackToCwd: boolean): string {
    const stripped = raw.trim().replace(/^['"]|['"]$/g, "");
    if (!stripped || stripped === "." || stripped.toUpperCase() === "CURRENT_CWD") {
        return fallbackToCwd ? process.cwd() : "";
    }
    // Check if an alternate root/cwd match resolves case cleanly
    return path.resolve(stripped);
}

async function handleCodebaseRequest(
    req: ParsedBridgeRequest,
    config: MainframeConfig,
): Promise<{ status: "OK" | "ERROR"; lines: string[] }> {
    const repoPath = resolveTargetPath(req.pathArg, true);
    if (!fs.existsSync(repoPath) || !fs.statSync(repoPath).isDirectory()) {
        return {
            status: "ERROR",
            lines: [
                "========================================================================",
                " INSPECTRA CODEBASE AUDIT - PATH ERROR",
                "========================================================================",
                ` Request ID : ${req.reqId}`,
                ` Entered    : ${req.pathArg}`,
                ` Resolved   : ${repoPath}`,
                " Error      : Directory does not exist on PC host.",
            ],
        };
    }

    const isFailureTest = req.extra.toUpperCase().startsWith("Y");
    const subScope = req.secondArg.trim();
    let targetSubpaths: string[] | undefined;
    let effectiveScopeLabel: string | undefined;

    if (subScope) {
        const candidates = subScope.split(",").map((s) => s.trim()).filter(Boolean);
        const validPaths = candidates.filter((c) => fs.existsSync(path.resolve(repoPath, c)));
        if (validPaths.length > 0) {
            targetSubpaths = validPaths;
            effectiveScopeLabel = validPaths.join(", ");
        } else {
            console.log(YELLOW(`  ! [${req.reqId}] Scope "${subScope.slice(0, 45)}" is not a subfolder in repo — scanning full repository.`));
        }
    }

    console.log(CYAN(`  [${req.reqId}] Scanning ${repoPath}${effectiveScopeLabel ? ` (scope: ${effectiveScopeLabel})` : ""}…`));

    const scanResult = await scanRepository(repoPath, undefined, targetSubpaths, effectiveScopeLabel);

    if (scanResult.records.length > 0) {
        try {
            const judgments = await runAiJudgmentPass(scanResult, () => {});
            for (const record of scanResult.records) {
                const judgment = (record.fullPath && judgments.get(record.fullPath)) ||
                                 judgments.get(record.filePath);
                if (judgment) {
                    record.usageType = judgment;
                }
            }
        } catch {
            // Fall back to static AST heuristics
        }
    }
    const conn = await checkHerculesConnectivity(config);
    const useTk5 = conn.online && config.mode !== "simulated";

    let reportText = "";
    let pipelineResult: Awaited<ReturnType<typeof runHerculesPipeline>>;

    if (useTk5) {
        pipelineResult = await runHerculesPipeline(scanResult, config, isFailureTest);
        reportText = pipelineResult.report;
    } else {
        reportText = buildSimulatedReport(scanResult, isFailureTest);
        pipelineResult = {
            report: reportText,
            jobNames: { clean: "SIMCLN", upload: "SIMUPL", sort: "SIMSRT", cobol: "SIMCOB", rexx: "SIMREX", integrity: "SIMCHK", report: "SIMRPT" },
            datasetNames: {},
            stages: [
                { stage: "JCL SORT", returnCode: "0000", status: "SIMULATED" },
                { stage: "COBOL Match-Merge", returnCode: "0000", status: "SIMULATED" },
                { stage: "REXX Deduplication", returnCode: "0000", status: "SIMULATED" },
                { stage: "Integrity Check", returnCode: isFailureTest ? "0012" : "0000", status: "SIMULATED" },
            ],
            integrityVerified: !isFailureTest,
        };
    }

    const dbSave = await recordCodebaseExecutionToVsam(
        scanResult,
        repoPath,
        isFailureTest,
        useTk5,
        pipelineResult,
    );

    const totalGenuine = scanResult.records.filter((r) => r.usageType === "GENUINE").length;
    const totalPseudo = scanResult.records.filter((r) => r.usageType === "PSEUDO").length;
    const evalCount = totalGenuine + totalPseudo;
    const authPct = evalCount > 0 ? Math.round((totalGenuine / evalCount) * 100) : 0;

    const techCounts = new Map<string, { total: number; genuine: number; pseudo: number }>();
    for (const r of scanResult.records) {
        const cur = techCounts.get(r.techName) ?? { total: 0, genuine: 0, pseudo: 0 };
        cur.total++;
        if (r.usageType === "GENUINE") cur.genuine++;
        else if (r.usageType === "PSEUDO") cur.pseudo++;
        techCounts.set(r.techName, cur);
    }

    const topTechRows = [...techCounts.entries()]
        .sort((a, b) => b[1].total - a[1].total)
        .slice(0, 12)
        .map(([name, c]) =>
            `   ${name.padEnd(14)} Total:${String(c.total).padStart(4)}  Gen:${String(c.genuine).padStart(4)}  Psd:${String(c.pseudo).padStart(4)}`
        );

    const stageRows = pipelineResult.stages.map(
        (s) => `   ${s.stage.padEnd(22)} RC=${s.returnCode}  [${s.status}]`,
    );

    return {
        status: "OK",
        lines: [
            "========================================================================",
            " INSPECTRA CODEBASE AUDIT REPORT (TSO 3270 BRIDGE)",
            "========================================================================",
            ` Request ID   : ${req.reqId}      VSAM Key : ${dbSave.record.id}`,
            ` Repository   : ${repoPath}`,
            ` Scope        : ${subScope || "Entire Repository"}`,
            ` Mode         : ${useTk5 ? "LIVE HERCULES TK5 MVS" : "SIMULATED"}   Req4 Fail Test: ${isFailureTest ? "YES" : "NO"}`,
            ` Files Scanned: ${scanResult.totalFiles}  (With Imports: ${scanResult.filesWithImports})`,
            ` Tech Records : ${scanResult.records.length}  | Genuine: ${totalGenuine}  Pseudo: ${totalPseudo} (${authPct}%)`,
            ` Verdict/Grade: ${dbSave.record.verdict} / ${dbSave.record.grade}  | KSDS Sync: ${dbSave.herculesSynced ? "SYNCED" : "LOCAL"}`,
            "------------------------------------------------------------------------",
            " MAINFRAME PIPELINE STAGES:",
            ...stageRows,
            "------------------------------------------------------------------------",
            " TOP DETECTED TECHNOLOGIES:",
            ...(topTechRows.length > 0 ? topTechRows : ["   (No technology imports matched)"]),
            "------------------------------------------------------------------------",
            " RAW BATCH REPORT EXCERPT:",
            ...reportText.split(/\r?\n/).slice(0, 35),
            "========================================================================",
        ],
    };
}

export function resolveAssignmentDocPath(raw: string): string {
    const resolved = resolveTargetPath(raw, false);
    if (!resolved) return "";
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        return resolved;
    }
    if (!path.extname(resolved)) {
        for (const ext of [".pdf", ".docx", ".PDF", ".DOCX"]) {
            const candidate = `${resolved}${ext}`;
            if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
                return candidate;
            }
        }
    }
    return resolved;
}

async function handleAssignmentRequest(
    req: ParsedBridgeRequest,
): Promise<{ status: "OK" | "ERROR"; lines: string[] }> {
    const docPath = resolveAssignmentDocPath(req.pathArg);
    if (!docPath || !fs.existsSync(docPath) || !fs.statSync(docPath).isFile()) {
        console.log(YELLOW(`  ! [${req.reqId}] Document not found: "${req.pathArg}" -> resolved "${docPath || "(empty)"}"`));
        return {
            status: "ERROR",
            lines: [
                "========================================================================",
                " INSPECTRA ASSIGNMENT AUDIT - FILE ERROR",
                "========================================================================",
                ` Request ID : ${req.reqId}`,
                ` Entered    : ${req.pathArg}`,
                ` Resolved   : ${docPath || "(empty)"}`,
                " Error      : Assignment PDF/DOCX file does not exist on PC.",
                " Tip        : TARGET PATH (1) holds 55 chars; continue long paths",
                "              on TARGET PATH (2) and include .pdf or .docx.",
            ],
        };
    }

    let problemStatement = req.secondArg.trim();
    if (problemStatement.startsWith("@")) {
        const promptFile = path.resolve(problemStatement.slice(1).trim().replace(/^['"]|['"]$/g, ""));
        if (fs.existsSync(promptFile) && fs.statSync(promptFile).isFile()) {
            problemStatement = fs.readFileSync(promptFile, "utf-8").trim();
            console.log(DIM(`  [${req.reqId}] Loaded problem statement from ${promptFile} (${problemStatement.length} chars)`));
        } else {
            console.log(YELLOW(`  ! [${req.reqId}] Problem file not found: ${promptFile}, using literal text`));
        }
    }
    if (!problemStatement) {
        problemStatement = "Evaluate assignment code quality and completeness";
    }
    console.log(CYAN(`  [${req.reqId}] Evaluating assignment ${docPath}…`));

    const cfg = getConfig();
    const out = await executeAssignmentAuditPipeline({
        docPath,
        problemStatement,
        timeoutMs: cfg.assignment.timeoutSeconds * 1000,
        interactive: false,
        onPhase: (msg) => console.log(DIM(`    [${req.reqId}] ${msg}`)),
        onWarn: (msg) => console.log(YELLOW(`    [${req.reqId}] ! ${msg}`)),
    });

    const a = out.report.analysis;
    const suggestionLines = a.suggestions.slice(0, 8).map(
        (s, idx) => `   ${idx + 1}. [${s.priority}] ${s.category}: ${s.description}`,
    );
    const stageLines = out.report.tk5Verification.stages.map(
        (st) => `   ${st.stage.padEnd(24)} RC=${st.returnCode}  [${st.status}]`,
    );

    return {
        status: "OK",
        lines: [
            "========================================================================",
            " INSPECTRA ASSIGNMENT AUDIT REPORT (TSO 3270 BRIDGE)",
            "========================================================================",
            ` Request ID   : ${req.reqId}      VSAM Key : ${out.vsamKey || "N/A"}`,
            ` File         : ${path.basename(docPath)} (${out.report.fileType.toUpperCase()}, ${out.report.pageCount} pages)`,
            ` Problem      : ${problemStatement}`,
            ` Z_ID Check   : ${a.zIdCheck.consistent ? "CONSISTENT" : "INCONSISTENT"} (${a.zIdCheck.found.join(", ") || "None"})`,
            ` Verdict      : ${a.completionVerdict}   | Optimization Grade: ${a.overallOptimizationGrade}`,
            ` Match Score  : ${a.problemStatementMatchPercent}%   | Plagiarism: ${a.plagiarismPercentage ?? 0}%`,
            ` Requirements : ${a.requirementsMet}/${a.requirementsTotal} met   | Engine: ${a.usedFallback ? "Static Heuristic" : "AI Vision/LLM"}`,
            out.timedOut ? ` Timeout Note : Partial timeout during stage "${out.timedOutStage}"` : " Completion   : Completed within fixed budget",
            ` TK5 KSDS Sync: ${out.herculesSynced ? "SYNCED" : "LOCAL"}`,
            out.autoSavedPath ? ` PC Saved     : ${path.basename(out.autoSavedPath)}` : "",
            "------------------------------------------------------------------------",
            " MAINFRAME TK5 STAGES:",
            ...stageLines,
            "------------------------------------------------------------------------",
            " KEY FEEDBACK & SUGGESTIONS:",
            ...(suggestionLines.length > 0 ? suggestionLines : ["   (No major issues flagged)"]),
            "========================================================================",
        ].filter(Boolean),
    };
}

function handleHistoryRequest(req: ParsedBridgeRequest): { status: "OK"; lines: string[] } {
    const keyFilter = req.extra.trim().toUpperCase();
    if (keyFilter) {
        const rec = getRecordById(keyFilter);
        if (!rec) {
            return {
                status: "OK",
                lines: [
                    "========================================================================",
                    " INSPECTRA VSAM HISTORY QUERY (HERC01.AUDIT.HIST.KSDS)",
                    "========================================================================",
                    ` Lookup Key : ${keyFilter}`,
                    " Result     : No matching record found in VSAM KSDS database.",
                ],
            };
        }
        return {
            status: "OK",
            lines: [
                "========================================================================",
                ` VSAM RECORD DETAIL - KEY ${rec.id}`,
                "========================================================================",
                ` Key          : ${rec.id}`,
                ` Timestamp    : ${rec.timestamp}  (Julian: ${rec.julianDate} ${rec.formattedTime})`,
                ` Type / Mode  : ${rec.executionType} / ${rec.mode}`,
                ` Target       : ${rec.targetName}`,
                ` Path         : ${rec.targetPath}`,
                ` Scope / Z_ID : ${rec.scopeOrZId}`,
                ` Score / Grade: ${rec.primaryScore}% / ${rec.grade}   Verdict: ${rec.verdict}`,
                ` Return Code  : ${rec.returnCode}   Status: ${rec.status}`,
                ` Records      : ${rec.recordCount}`,
                "------------------------------------------------------------------------",
                " RAW 160-BYTE VSAM KSDS RECORD:",
                `   ${(rec.vsamRecord || "").slice(0, 80)}`,
                `   ${(rec.vsamRecord || "").slice(80, 160)}`,
                "========================================================================",
            ],
        };
    }

    const records = queryRecords();
    const recent = [...records].reverse().slice(0, 25);
    const rows = recent.map((r) =>
        `${r.id.padEnd(10)} ${r.executionType === "ASSIGNMENT" ? "ASGN" : "CODE"} ${r.targetName.slice(0, 22).padEnd(22)} ${String(r.primaryScore).padStart(3)}% ${r.grade.padEnd(3)} ${r.status}`
    );

    return {
        status: "OK",
        lines: [
            "========================================================================",
            " INSPECTRA VSAM KSDS HISTORY LEDGER (HERC01.AUDIT.HIST.KSDS)",
            "========================================================================",
            ` Total Stored Records: ${records.length}   (Showing latest ${recent.length})`,
            " TIP: Enter any KEY in VSAM KEY field + Option 3 for full record.",
            "------------------------------------------------------------------------",
            " KEY        TYPE TARGET                 SCR  GRD STATUS",
            " ---------- ---- ---------------------- ---- --- ----------",
            ...(rows.length > 0 ? rows : [" (No execution records recorded yet)"]),
            "========================================================================",
        ],
    };
}

async function handleStatusRequest(req: ParsedBridgeRequest, config: MainframeConfig): Promise<{ status: "OK"; lines: string[] }> {
    const conn = await checkHerculesConnectivity(config);
    const records = queryRecords();
    const cfg = getConfig();
    const latest = records[records.length - 1];
    return {
        status: "OK",
        lines: [
            "========================================================================",
            " INSPECTRA BRIDGE DAEMON & TK5 STATUS",
            "========================================================================",
            ` Request ID   : ${req.reqId}`,
            ` Bridge Status: ONLINE (PID ${process.pid})`,
            ` Working Dir  : ${process.cwd()}`,
            ` Hercules TK5 : ${config.host}  3505=${conn.cardReader ? "UP" : "DOWN"}  8038=${conn.httpConsole ? "UP" : "DOWN"}`,
            ` MVS Prefix   : ${config.datasetPrefix}  User=${config.user}`,
            ` OpenRouter   : ${cfg.openRouterApiKey ? "CONFIGURED" : "NOT SET (Heuristic Fallback)"} (${cfg.defaultModel})`,
            ` VSAM Records : ${records.length}`,
            latest ? ` Latest Run   : ${latest.id} (${latest.targetName}, ${latest.grade}, ${latest.status})` : " Latest Run   : (None)",
            "========================================================================",
        ],
    };
}

/** Process a single assembled MVS TSO request and upload its 80-col output dataset. */
export async function processBridgeRequest(
    req: ParsedBridgeRequest,
    config: MainframeConfig,
): Promise<boolean> {
    let result: { status: "OK" | "ERROR"; lines: string[] };
    try {
        if (req.command === "CODE") {
            result = await handleCodebaseRequest(req, config);
        } else if (req.command === "ASGN") {
            result = await handleAssignmentRequest(req);
        } else if (req.command === "HIST") {
            result = handleHistoryRequest(req);
        } else {
            result = await handleStatusRequest(req, config);
        }
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        result = {
            status: "ERROR",
            lines: [
                "========================================================================",
                ` INSPECTRA BRIDGE EXECUTION ERROR (${req.command})`,
                "========================================================================",
                ` Request ID : ${req.reqId}`,
                ` Error      : ${msg}`,
            ],
        };
    }

    if (result.status === "ERROR") {
        const errDetail = result.lines.find((l) => l.includes("Error"))?.trim() || "Execution failed";
        console.log(YELLOW(`  ! [${req.reqId}] ${errDetail}`));
    }

    const up = await uploadBridgeOutput(req.reqId, result.status, req.command, result.lines, config);
    if (up.success) {
        console.log(GREEN(`  ${ICONS.check} [${req.reqId}] Uploaded result to ${config.datasetPrefix}.INSP.OUT (Job ${up.jobName}, RC=0000)`));
    } else {
        console.log(RED(`  ${ICONS.error} [${req.reqId}] Failed to upload output (Job ${up.jobName}: ${up.error || up.returnCode})`));
    }
    return up.success;
}

// ─── Interactive Bridge Runner ────────────────────────────────────────────────

export async function runBridgeMode(options?: {
    installPanel?: boolean;
    nonInteractive?: boolean;
}): Promise<void> {
    const config = defaultMainframeConfig();

    console.log();
    console.log(PURPLE.bold("  ╔══════════════════════════════════════════════════════════════════╗"));
    console.log(PURPLE.bold("  ║  ") + CYAN.bold("INSPECTRA 3270 TSO PANEL BRIDGE DAEMON") + PURPLE.bold("                         ║"));
    console.log(PURPLE.bold("  ║  ") + DIM("Real-Time MVS WTO Listener <-> Local AI/Scanner <-> TK5 Output ") + PURPLE.bold("║"));
    console.log(PURPLE.bold("  ╚══════════════════════════════════════════════════════════════════╝"));
    console.log();

    const conn = await checkHerculesConnectivity(config);
    if (!conn.online) {
        console.log(RED(`  ${ICONS.error} Hercules TK5 is offline at ${config.host} (3505:${conn.cardReader ? "OK" : "DOWN"}, 8038:${conn.httpConsole ? "OK" : "DOWN"}).`));
        console.log(DIM("  Start Hercules MVS TK5 first, then re-run \"inspectra bridge\".\n"));
        return;
    }

    console.log(GREEN(`  ${ICONS.check} Hercules TK5 ONLINE (${config.host} | Reader :${config.cardReaderPort} | Console :${config.httpPort})`));

    let shouldInstall = Boolean(options?.installPanel);
    if (!shouldInstall && !options?.nonInteractive) {
        const ans = await select({
            message: "Deploy / refresh MVS 3270 Panel (HERC01.EXEC(INSPANEL)) on TK5?",
            options: [
                { value: "yes", label: "Yes — Install/update HERC01.EXEC(INSPANEL) & HERC01.INSP.OUT now" },
                { value: "no", label: "No  — Already installed, start bridge listener immediately" },
            ],
        });
        if (isCancel(ans)) return;
        shouldInstall = ans === "yes";
    }

    if (shouldInstall) {
        console.log(CYAN(`  Installing ${config.datasetPrefix}.EXEC(INSPANEL) onto Hercules TK5…`));
        const res = await installTsoPanelToTk5(config);
        if (res.success) {
            console.log(GREEN(`  ${ICONS.check} ${res.detail} (Job ${res.jobName})`));
        } else {
            console.log(YELLOW(`  ${ICONS.warn} Panel install warning: ${res.detail}`));
        }
    }

    const assembler = new SyslogRequestAssembler();
    try {
        const baselineLog = await fetchSyslog(config, 150);
        assembler.seedHandled(collectSyslogReqIds(baselineLog));
    } catch {
        // Ignore initial baseline failure; polling retries automatically
    }

    console.log();
    console.log(CYAN.bold("  How to Operate from Your Mainframe 3270 Terminal:"));
    console.log(`    1. Connect TN3270 client to ${YELLOW(`${config.host}:${config.tn3270Port}`)} and log onto TSO as ${BOLD(config.user)}`);
    console.log(`    2. At TSO READY prompt, enter:  ${GREEN(`RX '${config.datasetPrefix}.EXEC(INSPANEL)'`)}`);
    console.log(`    3. Choose Option 1 (Codebase), 2 (Assignment), 3 (VSAM History), or 4 (Status)`);
    console.log();
    console.log(DIM(`  Listening on MVS WTO Console (${config.host}:${config.httpPort})… Press Ctrl+C to stop.\n`));

    let running = true;
    const onSigint = () => {
        running = false;
    };
    process.once("SIGINT", onSigint);
    process.once("SIGTERM", onSigint);

    try {
        while (running) {
            try {
                const syslogHtml = await fetchSyslog(config, 120);
                const readyReqs = assembler.ingest(syslogHtml);
                for (const req of readyReqs) {
                    console.log(CYAN(`\n  >> Incoming MVS 3270 Request [${req.reqId}] CMD=${req.command} EXTRA=${req.extra || "-"}`));
                    await processBridgeRequest(req, config);
                }
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                console.log(YELLOW(`  ${ICONS.warn} Syslog poll retry: ${msg}`));
            }
            if (!running) break;
            await new Promise((r) => setTimeout(r, 1200));
        }
    } finally {
        process.off("SIGINT", onSigint);
        process.off("SIGTERM", onSigint);
        console.log(DIM("\n  Inspectra TSO Panel Bridge stopped cleanly.\n"));
    }
}
