/**
 * Inspectra Configuration & First-Time Setup Manager
 * ---------------------------------------------------
 * Manages persistent user settings in ~/.inspectra/config.json
 * (or INSPECTRA_CONFIG_DIR if specified) so npm global installs,
 * npx runs, and local dev runs share clean, portable configuration.
 *
 * Also loads local .env files safely on both Node.js and Bun runtimes.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import chalk from "chalk";
import { select, text, password, confirm, spinner, isCancel } from "@clack/prompts";
import { ICONS } from "../terminal_ui/icons.ts";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface InspectraConfig {
    setupCompleted: boolean;
    openRouterApiKey: string;
    openRouterManagementKey: string;
    defaultModel: string;
    visionModel: string;
    tk5: {
        host: string;
        cardReaderPort: number;
        httpPort: number;
        tn3270Port: number;
        datasetPrefix: string;
        user: string;
        password: string;
        printerPath: string;
        pollIntervalMs: number;
        pollMaxAttempts: number;
        mode: "auto" | "hercules" | "simulated";
    };
    assignment: {
        timeoutSeconds: number;
        maxPdfPages: number;
    };
    telegram: {
        botToken: string;
        ownerId: string;
    };
}

// ─── Paths ────────────────────────────────────────────────────────────────────

export function getConfigDir(): string {
    return process.env.INSPECTRA_CONFIG_DIR
        ? path.resolve(process.env.INSPECTRA_CONFIG_DIR)
        : path.join(os.homedir(), ".inspectra");
}

export function getConfigPath(): string {
    return path.join(getConfigDir(), "config.json");
}

/**
 * Resolve persistent VSAM database / history directory.
 * - Uses INSPECTRA_DATA_DIR if set.
 * - Preserves existing local dev ./data/mainframe-vsam-history.json when invoked inside CLI-Tool.
 * - Otherwise uses writable ~/.inspectra/data so npm global runs never pollute user repos.
 */
export function getDataDir(): string {
    if (process.env.INSPECTRA_DATA_DIR) {
        return path.resolve(process.env.INSPECTRA_DATA_DIR);
    }
    const cwdDataHistory = path.resolve(process.cwd(), "data", "mainframe-vsam-history.json");
    if (fs.existsSync(cwdDataHistory)) {
        return path.resolve(process.cwd(), "data");
    }
    return path.join(getConfigDir(), "data");
}

// ─── Env & Defaults ───────────────────────────────────────────────────────────

function defaultConfigFromEnv(): InspectraConfig {
    const parsePort = (raw: string | undefined, fallback: number): number => {
        const n = Number.parseInt(raw || "", 10);
        return Number.isFinite(n) && n >= 1 && n <= 65535 ? n : fallback;
    };
    const parsePositive = (raw: string | undefined, fallback: number): number => {
        const n = Number.parseInt(raw || "", 10);
        return Number.isFinite(n) && n > 0 ? n : fallback;
    };

    const rawMode = (process.env.MAINFRAME_MODE || "auto").toLowerCase();
    const mode: InspectraConfig["tk5"]["mode"] =
        rawMode === "hercules" || rawMode === "simulated" ? rawMode : "auto";

    const timeoutMs = parsePositive(process.env.ASSIGNMENT_TIMEOUT_MS, 90_000);

    return {
        setupCompleted: false,
        openRouterApiKey: (process.env.OPENROUTER_API_KEY || process.env.api_Key || "").trim(),
        openRouterManagementKey: (process.env.management_key || process.env.OPENROUTER_MANAGEMENT_KEY || "").trim(),
        defaultModel: (process.env.default_mode || process.env.OPENROUTER_MODEL || "openrouter/free").trim(),
        visionModel: (process.env.VISION_MODEL || "").trim(),
        tk5: {
            host: (process.env.TK5_HOST || "127.0.0.1").trim(),
            cardReaderPort: parsePort(process.env.TK5_CARD_READER_PORT, 3505),
            httpPort: parsePort(process.env.TK5_HTTP_PORT, 8038),
            tn3270Port: parsePort(process.env.TK5_TN3270_PORT, 3270),
            datasetPrefix: (process.env.TK5_DATASET_PREFIX || "HERC01").trim().toUpperCase().slice(0, 8),
            user: (process.env.TK5_USER || "HERC01").trim().toUpperCase().slice(0, 8),
            password: (process.env.TK5_PASSWORD || "CUL8TR").trim(),
            printerPath: (process.env.TK5_PRINTER_PATH || "").trim(),
            pollIntervalMs: parsePositive(process.env.JOB_POLL_INTERVAL_MS, 2000),
            pollMaxAttempts: parsePositive(process.env.JOB_POLL_MAX_ATTEMPTS, 20),
            mode,
        },
        assignment: {
            timeoutSeconds: Math.max(20, Math.round(timeoutMs / 1000)),
            maxPdfPages: parsePositive(process.env.ASSIGNMENT_MAX_PAGES, 12),
        },
        telegram: {
            botToken: (process.env.TELEGRAM_BOT_TOKEN || "").trim(),
            ownerId: (process.env.TELEGRAM_OWNER_ID || "").trim(),
        },
    };
}

let cachedConfig: InspectraConfig | null = null;
let envLoaded = false;

/** Parse a local .env file without overwriting existing process.env variables (Node.js compatibility). */
function loadLocalDotEnvOnce(): void {
    if (envLoaded) return;
    envLoaded = true;
    const envPath = path.resolve(process.cwd(), ".env");
    if (!fs.existsSync(envPath)) return;

    try {
        const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith("#")) continue;
            const eqIdx = line.indexOf("=");
            if (eqIdx <= 0) continue;
            const key = line.slice(0, eqIdx).trim();
            let val = line.slice(eqIdx + 1).trim();
            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                val = val.slice(1, -1);
            }
            if (!(key in process.env)) {
                process.env[key] = val;
            }
        }
    } catch {
        // Ignore unreadable .env
    }
}

/** Sync active config object back to process.env so all modules observe changes immediately. */
export function applyConfigToEnv(cfg: InspectraConfig): void {
    if (cfg.openRouterApiKey) {
        process.env.OPENROUTER_API_KEY = cfg.openRouterApiKey;
        process.env.api_Key = cfg.openRouterApiKey;
    } else {
        delete process.env.OPENROUTER_API_KEY;
        delete process.env.api_Key;
    }

    if (cfg.openRouterManagementKey) {
        process.env.management_key = cfg.openRouterManagementKey;
    } else {
        delete process.env.management_key;
    }

    process.env.default_mode = cfg.defaultModel || "openrouter/free";
    if (cfg.visionModel) {
        process.env.VISION_MODEL = cfg.visionModel;
    } else {
        delete process.env.VISION_MODEL;
    }

    process.env.TK5_HOST = cfg.tk5.host;
    process.env.TK5_CARD_READER_PORT = String(cfg.tk5.cardReaderPort);
    process.env.TK5_HTTP_PORT = String(cfg.tk5.httpPort);
    process.env.TK5_TN3270_PORT = String(cfg.tk5.tn3270Port);
    process.env.TK5_DATASET_PREFIX = cfg.tk5.datasetPrefix;
    process.env.TK5_USER = cfg.tk5.user;
    process.env.TK5_PASSWORD = cfg.tk5.password;
    if (cfg.tk5.printerPath) {
        process.env.TK5_PRINTER_PATH = cfg.tk5.printerPath;
    } else {
        delete process.env.TK5_PRINTER_PATH;
    }
    process.env.JOB_POLL_INTERVAL_MS = String(cfg.tk5.pollIntervalMs);
    process.env.JOB_POLL_MAX_ATTEMPTS = String(cfg.tk5.pollMaxAttempts);
    process.env.MAINFRAME_MODE = cfg.tk5.mode;

    process.env.ASSIGNMENT_TIMEOUT_MS = String(cfg.assignment.timeoutSeconds * 1000);
    process.env.ASSIGNMENT_MAX_PAGES = String(cfg.assignment.maxPdfPages);

    if (cfg.telegram.botToken) {
        process.env.TELEGRAM_BOT_TOKEN = cfg.telegram.botToken;
    } else {
        delete process.env.TELEGRAM_BOT_TOKEN;
    }
    if (cfg.telegram.ownerId) {
        process.env.TELEGRAM_OWNER_ID = cfg.telegram.ownerId;
    } else {
        delete process.env.TELEGRAM_OWNER_ID;
    }
}

export function loadAndHydrateConfig(): InspectraConfig {
    loadLocalDotEnvOnce();
    const defaults = defaultConfigFromEnv();
    const cfgPath = getConfigPath();

    if (fs.existsSync(cfgPath)) {
        try {
            const raw = JSON.parse(fs.readFileSync(cfgPath, "utf-8")) as Partial<InspectraConfig>;
            const merged: InspectraConfig = {
                setupCompleted: Boolean(raw.setupCompleted ?? true),
                openRouterApiKey: typeof raw.openRouterApiKey === "string" ? raw.openRouterApiKey : defaults.openRouterApiKey,
                openRouterManagementKey: typeof raw.openRouterManagementKey === "string" ? raw.openRouterManagementKey : defaults.openRouterManagementKey,
                defaultModel: raw.defaultModel || defaults.defaultModel,
                visionModel: typeof raw.visionModel === "string" ? raw.visionModel : defaults.visionModel,
                tk5: {
                    ...defaults.tk5,
                    ...(raw.tk5 || {}),
                },
                assignment: {
                    ...defaults.assignment,
                    ...(raw.assignment || {}),
                },
                telegram: {
                    ...defaults.telegram,
                    ...(raw.telegram || {}),
                },
            };
            cachedConfig = merged;
            applyConfigToEnv(merged);
            return merged;
        } catch {
            // Fall through to defaults if config file is corrupt
        }
    }

    cachedConfig = defaults;
    applyConfigToEnv(defaults);
    return defaults;
}

export function getConfig(): InspectraConfig {
    return cachedConfig ?? loadAndHydrateConfig();
}

export function saveConfig(cfg: InspectraConfig): void {
    const dir = getConfigDir();
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    const cfgPath = getConfigPath();
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), { encoding: "utf-8", mode: 0o600 });
    cachedConfig = cfg;
    applyConfigToEnv(cfg);
}

export function maskSecret(secret: string | undefined): string {
    if (!secret || !secret.trim()) return chalk.dim("(not set)");
    const s = secret.trim();
    if (s.length <= 8) return "*".repeat(s.length);
    return `${s.slice(0, 6)}...${s.slice(-4)}`;
}

// ─── Validation Helpers ───────────────────────────────────────────────────────

function safeTrim(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

function validatePort(value: string | undefined): string | undefined {
    const num = Number.parseInt(safeTrim(value), 10);
    if (!Number.isFinite(num) || num < 1 || num > 65535) {
        return "Enter a valid TCP port (1–65535).";
    }
    return undefined;
}

function validatePositiveInt(value: string | undefined, min: number, max: number): string | undefined {
    const num = Number.parseInt(safeTrim(value), 10);
    if (!Number.isFinite(num) || num < min || num > max) {
        return `Enter a number between ${min} and ${max}.`;
    }
    return undefined;
}

// ─── Interactive Setup & Settings UI ─────────────────────────────────────────

const CYAN   = chalk.hex("#00d4ff");
const PURPLE = chalk.hex("#a855f7");
const GREEN  = chalk.hex("#4ade80");
const YELLOW = chalk.hex("#facc15");
const RED    = chalk.hex("#f87171");
const DIM    = chalk.dim;
const BOLD   = chalk.bold;

async function testTk5ConnectivityBanner(cfg: InspectraConfig): Promise<void> {
    const s = spinner();
    s.start(`Testing Hercules TK5 connection (${cfg.tk5.host}:${cfg.tk5.cardReaderPort} & :${cfg.tk5.httpPort})…`);
    try {
        const { checkHerculesConnectivity } = await import("../modes/mainframe/hercules-client.ts");
        const res = await checkHerculesConnectivity({
            host: cfg.tk5.host,
            cardReaderPort: cfg.tk5.cardReaderPort,
            httpPort: cfg.tk5.httpPort,
            tn3270Port: cfg.tk5.tn3270Port,
            datasetPrefix: cfg.tk5.datasetPrefix,
            user: cfg.tk5.user,
            password: cfg.tk5.password,
            printerPath: cfg.tk5.printerPath || undefined,
            pollIntervalMs: cfg.tk5.pollIntervalMs,
            pollMaxAttempts: cfg.tk5.pollMaxAttempts,
            mode: cfg.tk5.mode,
        });
        s.stop(res.online ? "TK5 connectivity check completed." : "TK5 check finished.");

        if (res.online) {
            console.log(GREEN(`  ${ICONS.check} Hercules TK5 is ONLINE! (Card Reader ${cfg.tk5.cardReaderPort}: OK, HTTP ${cfg.tk5.httpPort}: OK)\n`));
        } else {
            console.log(YELLOW(`  ${ICONS.warn} Hercules TK5 not currently reachable — simulated mode will work automatically until TK5 starts.`));
            console.log(DIM(`     Card Reader (${cfg.tk5.cardReaderPort}): ${res.cardReader ? "OK" : "Offline"} | HTTP Console (${cfg.tk5.httpPort}): ${res.httpConsole ? "OK" : "Offline"}\n`));
        }
    } catch {
        s.stop("TK5 check skipped.");
    }
}

/**
 * Run First-Time Setup Wizard interactively when no config exists yet
 * or when explicitly triggered by the user.
 */
export async function runSetupWizard(force: boolean = false): Promise<InspectraConfig> {
    const current = getConfig();
    const cfgPath = getConfigPath();
    const configExists = fs.existsSync(cfgPath);

    if (!force && configExists && current.setupCompleted) {
        return current;
    }

    // If running in an existing dev workspace where .env already supplies API key & no config file yet,
    // ask user cleanly OR if completely missing API key (fresh npm install), run wizard directly.
    const hasEnvApiKey = Boolean(current.openRouterApiKey);
    if (!force && !configExists && hasEnvApiKey) {
        const synced: InspectraConfig = { ...current, setupCompleted: true };
        saveConfig(synced);
        return synced;
    }

    console.log();
    console.log(PURPLE.bold("  ╔══════════════════════════════════════════════════════════════════╗"));
    console.log(PURPLE.bold("  ║  ") + CYAN.bold("INSPECTRA — FIRST-TIME PRODUCTION SETUP WIZARD") + PURPLE.bold("                  ║"));
    console.log(PURPLE.bold("  ║  ") + DIM("Configure API keys, MVS TK5 ports, Assignment & Telegram       ") + PURPLE.bold("║"));
    console.log(PURPLE.bold("  ╚══════════════════════════════════════════════════════════════════╝"));
    console.log(DIM(`\n  Settings will be saved to: ${cfgPath}\n`));

    // 1. OpenRouter API Key
    const apiKeyInput = await password({
        message: "OpenRouter API Key (get one at https://openrouter.ai/keys — leave empty to configure later):",
    });
    if (isCancel(apiKeyInput)) {
        console.log(YELLOW("\n  Setup skipped — using default settings for this session.\n"));
        return current;
    }
    const resolvedApiKey = (apiKeyInput as string || "").trim() || current.openRouterApiKey;

    if (!resolvedApiKey) {
        console.log(YELLOW(`  ${ICONS.warn} No API key entered. AI OCR/Analysis will use local heuristics until you add one in Settings.\n`));
    }

    const modelInput = await text({
        message: "Default OpenRouter AI model ID:",
        initialValue: current.defaultModel || "openrouter/free",
        placeholder: "openrouter/free",
    });
    if (isCancel(modelInput)) return current;

    const visionInput = await text({
        message: "Vision/OCR model ID for PDF screenshots (leave blank to use default model):",
        initialValue: current.visionModel || "",
        placeholder: "e.g. google/gemini-2.0-flash-001 or leave blank",
    });
    if (isCancel(visionInput)) return current;

    // 2. MVS TK5 Settings
    console.log(CYAN.bold("\n  ── Hercules MVS TK5 Connection Settings ──\n"));

    const tk5HostInput = await text({
        message: "MVS TK5 Host:",
        initialValue: current.tk5.host,
        validate: (v) => (!(v || "").trim() ? "Host cannot be empty." : undefined),
    });
    if (isCancel(tk5HostInput)) return current;

    const cardPortInput = await text({
        message: "TK5 Card Reader Port (JCL submission):",
        initialValue: String(current.tk5.cardReaderPort),
        validate: validatePort,
    });
    if (isCancel(cardPortInput)) return current;

    const httpPortInput = await text({
        message: "TK5 HTTP Console Port (Syslog / Job status):",
        initialValue: String(current.tk5.httpPort),
        validate: validatePort,
    });
    if (isCancel(httpPortInput)) return current;

    const tnPortInput = await text({
        message: "TK5 TN3270 Terminal Port:",
        initialValue: String(current.tk5.tn3270Port),
        validate: validatePort,
    });
    if (isCancel(tnPortInput)) return current;

    const userInput = await text({
        message: "MVS TSO User ID & Dataset Prefix:",
        initialValue: current.tk5.user,
        validate: (v) => (!(v || "").trim() ? "User ID cannot be empty." : undefined),
    });
    if (isCancel(userInput)) return current;

    const passInput = await text({
        message: "MVS Password:",
        initialValue: current.tk5.password,
    });
    if (isCancel(passInput)) return current;

    // 3. Assignment Mode Timeout
    const timeoutInput = await text({
        message: "Assignment Mode fixed timeout (seconds — auto-exits with diagnostic report if exceeded):",
        initialValue: String(current.assignment.timeoutSeconds),
        validate: (v) => validatePositiveInt(v, 20, 600),
    });
    if (isCancel(timeoutInput)) return current;

    // 4. Optional Telegram Bot Setup
    const wantTelegram = await confirm({
        message: "Do you want to configure Telegram Bot credentials now? (Optional)",
        initialValue: Boolean(current.telegram.botToken),
    });
    if (isCancel(wantTelegram)) return current;

    let botToken = current.telegram.botToken;
    let ownerId = current.telegram.ownerId;

    if (wantTelegram) {
        const tokenPrompt = await password({
            message: "Telegram Bot Token (from @BotFather):",
        });
        if (!isCancel(tokenPrompt) && safeTrim(tokenPrompt)) {
            botToken = safeTrim(tokenPrompt);
        }
        const ownerPrompt = await text({
            message: "Telegram Owner Chat ID (numeric ID):",
            initialValue: current.telegram.ownerId,
        });
        if (!isCancel(ownerPrompt)) {
            ownerId = safeTrim(ownerPrompt) || current.telegram.ownerId;
        }
    }

    const cleanUser = (safeTrim(userInput) || current.tk5.user || "HERC01").toUpperCase().slice(0, 8);
    const updated: InspectraConfig = {
        setupCompleted: true,
        openRouterApiKey: resolvedApiKey,
        openRouterManagementKey: current.openRouterManagementKey,
        defaultModel: safeTrim(modelInput) || "openrouter/free",
        visionModel: safeTrim(visionInput),
        tk5: {
            ...current.tk5,
            host: safeTrim(tk5HostInput) || current.tk5.host,
            cardReaderPort: Number.parseInt(safeTrim(cardPortInput), 10) || current.tk5.cardReaderPort,
            httpPort: Number.parseInt(safeTrim(httpPortInput), 10) || current.tk5.httpPort,
            tn3270Port: Number.parseInt(safeTrim(tnPortInput), 10) || current.tk5.tn3270Port,
            datasetPrefix: cleanUser,
            user: cleanUser,
            password: safeTrim(passInput) || current.tk5.password,
        },
        assignment: {
            ...current.assignment,
            timeoutSeconds: Number.parseInt(safeTrim(timeoutInput), 10) || current.assignment.timeoutSeconds,
        },
        telegram: {
            botToken,
            ownerId,
        },
    };

    saveConfig(updated);
    console.log(GREEN(`\n  ${ICONS.check} Configuration saved cleanly to ${cfgPath}\n`));
    await testTk5ConnectivityBanner(updated);
    return updated;
}

export async function ensureFirstTimeSetup(): Promise<InspectraConfig> {
    const cfg = loadAndHydrateConfig();
    if (!cfg.setupCompleted || !fs.existsSync(getConfigPath())) {
        return await runSetupWizard(false);
    }
    return cfg;
}

// ─── Interactive Settings Menu ────────────────────────────────────────────────

function printCurrentConfigSummary(cfg: InspectraConfig): void {
    console.log();
    console.log(CYAN("  ╭── CURRENT CONFIGURATION ─────────────────────────────────────────╮"));
    console.log(`  │  ${BOLD("Config File      :")} ${DIM(getConfigPath())}`);
    console.log(`  │  ${BOLD("VSAM Data Dir    :")} ${DIM(getDataDir())}`);
    console.log(`  │  ${BOLD("OpenRouter Key   :")} ${maskSecret(cfg.openRouterApiKey)}`);
    console.log(`  │  ${BOLD("Management Key   :")} ${maskSecret(cfg.openRouterManagementKey)}`);
    console.log(`  │  ${BOLD("Default AI Model :")} ${CYAN(cfg.defaultModel)}`);
    console.log(`  │  ${BOLD("Vision OCR Model :")} ${cfg.visionModel ? CYAN(cfg.visionModel) : DIM("(same as default)")}`);
    console.log(`  │  ${BOLD("MVS TK5 Target   :")} ${GREEN(`${cfg.tk5.host}`)}  Reader:${YELLOW(String(cfg.tk5.cardReaderPort))}  HTTP:${YELLOW(String(cfg.tk5.httpPort))}  3270:${YELLOW(String(cfg.tk5.tn3270Port))}`);
    console.log(`  │  ${BOLD("MVS Credentials  :")} User:${BOLD(cfg.tk5.user)}  Prefix:${BOLD(cfg.tk5.datasetPrefix)}  Mode:${MAGENTA_BADGE(cfg.tk5.mode)}`);
    console.log(`  │  ${BOLD("Assignment Limit :")} ${YELLOW(`${cfg.assignment.timeoutSeconds}s`)} timeout  |  Max PDF OCR Pages: ${CYAN(String(cfg.assignment.maxPdfPages))}`);
    console.log(`  │  ${BOLD("Telegram Bot     :")} Token:${maskSecret(cfg.telegram.botToken)}  Owner:${cfg.telegram.ownerId ? GREEN(cfg.telegram.ownerId) : DIM("(not set)")}`);
    console.log(CYAN("  ╰──────────────────────────────────────────────────────────────────╯"));
    console.log();
}

function MAGENTA_BADGE(val: string): string {
    return chalk.hex("#ec4899").bold(val.toUpperCase());
}

export async function runSettingsMode(): Promise<void> {
    while (true) {
        const cfg = getConfig();
        console.log();
        console.log(PURPLE.bold("  ╔══════════════════════════════════════════════════════════════════╗"));
        console.log(PURPLE.bold("  ║  ") + CYAN.bold(`${ICONS.settings} INSPECTRA SETTINGS & CONNECTION MANAGER`) + PURPLE.bold("              ║"));
        console.log(PURPLE.bold("  ╚══════════════════════════════════════════════════════════════════╝"));
        printCurrentConfigSummary(cfg);

        const choice = await select({
            message: chalk.hex("#ffffcc").bold("What would you like to configure?"),
            options: [
                { value: "api", label: "🔑 API Keys & AI Models (OpenRouter Key, Management Key, Text & Vision Models)" },
                { value: "tk5", label: `${ICONS.mainframe} MVS TK5 Connection & Ports (Host, 3505, 8038, 3270, User/Prefix, Timeouts)` },
                { value: "assignment", label: `${ICONS.assignment} Assignment Mode Timeout & OCR Limits` },
                { value: "telegram", label: `${ICONS.telegram} Telegram Bot Token & Owner Chat ID` },
                { value: "test_tk5", label: "🔌 Test Hercules TK5 Connection Now" },
                { value: "wizard", label: "🧙 Re-run Full First-Time Setup Wizard" },
                { value: "back", label: `${ICONS.exit} Back` },
            ],
        });

        if (isCancel(choice) || choice === "back") {
            return;
        }

        if (choice === "api") {
            const keyIn = await password({
                message: `New OpenRouter API Key (current: ${maskSecret(cfg.openRouterApiKey)} — leave blank to keep current):`,
            });
            if (isCancel(keyIn)) continue;

            const mgmtIn = await password({
                message: `New OpenRouter Management Key (current: ${maskSecret(cfg.openRouterManagementKey)} — leave blank to keep current):`,
            });
            if (isCancel(mgmtIn)) continue;

            const modelIn = await text({
                message: "Default AI Text Model ID:",
                initialValue: cfg.defaultModel,
            });
            if (isCancel(modelIn)) continue;

            const visionIn = await text({
                message: "Vision/OCR Model ID (enter '-' to clear and use default model):",
                initialValue: cfg.visionModel || "",
            });
            if (isCancel(visionIn)) continue;

            const cleanVision = safeTrim(visionIn);
            const updated: InspectraConfig = {
                ...cfg,
                setupCompleted: true,
                openRouterApiKey: safeTrim(keyIn) || cfg.openRouterApiKey,
                openRouterManagementKey: safeTrim(mgmtIn) || cfg.openRouterManagementKey,
                defaultModel: safeTrim(modelIn) || "openrouter/free",
                visionModel: cleanVision === "-" ? "" : cleanVision,
            };
            saveConfig(updated);
            console.log(GREEN(`\n  ${ICONS.check} API & AI model settings saved.\n`));
        } else if (choice === "tk5") {
            const host = await text({
                message: "Hercules TK5 Host:",
                initialValue: cfg.tk5.host,
                validate: (v) => (!safeTrim(v) ? "Host is required." : undefined),
            });
            if (isCancel(host)) continue;

            const cardPort = await text({
                message: "Card Reader Port (default 3505):",
                initialValue: String(cfg.tk5.cardReaderPort),
                validate: validatePort,
            });
            if (isCancel(cardPort)) continue;

            const httpPort = await text({
                message: "HTTP Console Port (default 8038):",
                initialValue: String(cfg.tk5.httpPort),
                validate: validatePort,
            });
            if (isCancel(httpPort)) continue;

            const tnPort = await text({
                message: "TN3270 Terminal Port (default 3270):",
                initialValue: String(cfg.tk5.tn3270Port),
                validate: validatePort,
            });
            if (isCancel(tnPort)) continue;

            const prefix = await text({
                message: "Dataset Prefix (default HERC01):",
                initialValue: cfg.tk5.datasetPrefix,
                validate: (v) => (!safeTrim(v) ? "Prefix required." : undefined),
            });
            if (isCancel(prefix)) continue;

            const user = await text({
                message: "MVS User ID (default HERC01):",
                initialValue: cfg.tk5.user,
                validate: (v) => (!safeTrim(v) ? "User ID required." : undefined),
            });
            if (isCancel(user)) continue;

            const pwd = await text({
                message: "MVS Password:",
                initialValue: cfg.tk5.password,
            });
            if (isCancel(pwd)) continue;

            const pollMax = await text({
                message: "Max JCL poll attempts per job (2s/attempt, default 20 = 40s):",
                initialValue: String(cfg.tk5.pollMaxAttempts),
                validate: (v) => validatePositiveInt(v, 3, 120),
            });
            if (isCancel(pollMax)) continue;

            const mode = await select({
                message: "Mainframe Execution Mode:",
                initialValue: cfg.tk5.mode,
                options: [
                    { value: "auto", label: "Auto (Use TK5 if online, Simulated fallback if offline)" },
                    { value: "hercules", label: "Force Hercules TK5" },
                    { value: "simulated", label: "Always Simulated (Offline Mode)" },
                ],
            });
            if (isCancel(mode)) continue;

            const updated: InspectraConfig = {
                ...cfg,
                setupCompleted: true,
                tk5: {
                    ...cfg.tk5,
                    host: safeTrim(host) || cfg.tk5.host,
                    cardReaderPort: Number.parseInt(safeTrim(cardPort), 10) || cfg.tk5.cardReaderPort,
                    httpPort: Number.parseInt(safeTrim(httpPort), 10) || cfg.tk5.httpPort,
                    tn3270Port: Number.parseInt(safeTrim(tnPort), 10) || cfg.tk5.tn3270Port,
                    datasetPrefix: (safeTrim(prefix) || cfg.tk5.datasetPrefix).toUpperCase().slice(0, 8),
                    user: (safeTrim(user) || cfg.tk5.user).toUpperCase().slice(0, 8),
                    password: safeTrim(pwd),
                    pollMaxAttempts: Number.parseInt(safeTrim(pollMax), 10) || cfg.tk5.pollMaxAttempts,
                    mode: mode as InspectraConfig["tk5"]["mode"],
                },
            };
            saveConfig(updated);
            console.log(GREEN(`\n  ${ICONS.check} MVS TK5 settings saved.\n`));
            await testTk5ConnectivityBanner(updated);
        } else if (choice === "assignment") {
            const timeoutIn = await text({
                message: "Assignment Mode fixed execution timeout (seconds, 20–600):",
                initialValue: String(cfg.assignment.timeoutSeconds),
                validate: (v) => validatePositiveInt(v, 20, 600),
            });
            if (isCancel(timeoutIn)) continue;

            const pagesIn = await text({
                message: "Max PDF pages to OCR per assignment (1–50):",
                initialValue: String(cfg.assignment.maxPdfPages),
                validate: (v) => validatePositiveInt(v, 1, 50),
            });
            if (isCancel(pagesIn)) continue;

            const updated: InspectraConfig = {
                ...cfg,
                setupCompleted: true,
                assignment: {
                    timeoutSeconds: Number.parseInt(safeTrim(timeoutIn), 10) || cfg.assignment.timeoutSeconds,
                    maxPdfPages: Number.parseInt(safeTrim(pagesIn), 10) || cfg.assignment.maxPdfPages,
                },
            };
            saveConfig(updated);
            console.log(GREEN(`\n  ${ICONS.check} Assignment Mode settings saved.\n`));
        } else if (choice === "telegram") {
            const tokenIn = await password({
                message: `Telegram Bot Token (current: ${maskSecret(cfg.telegram.botToken)} — leave blank to keep current):`,
            });
            if (isCancel(tokenIn)) continue;

            const ownerIn = await text({
                message: "Telegram Owner Chat ID:",
                initialValue: cfg.telegram.ownerId,
            });
            if (isCancel(ownerIn)) continue;

            const updated: InspectraConfig = {
                ...cfg,
                setupCompleted: true,
                telegram: {
                    botToken: safeTrim(tokenIn) || cfg.telegram.botToken,
                    ownerId: safeTrim(ownerIn),
                },
            };
            saveConfig(updated);
            console.log(GREEN(`\n  ${ICONS.check} Telegram settings saved.\n`));
        } else if (choice === "test_tk5") {
            await testTk5ConnectivityBanner(cfg);
        } else if (choice === "wizard") {
            await runSetupWizard(true);
        }
    }
}
