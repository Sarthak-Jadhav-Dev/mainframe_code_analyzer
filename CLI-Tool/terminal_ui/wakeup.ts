import { select, confirm, isCancel } from "@clack/prompts";
import chalk from "chalk";
import figlet from "figlet";
import { runCliMode } from "../modes/cli.ts";
import { runTelegramMode } from "../modes/telegram/index.ts";
import { ensureFirstTimeSetup, runSettingsMode, getConfig } from "../config/settings.ts";
import { ICONS } from "./icons.ts";

const BANNERFONT = "ANSI SHADOW";
const SHADOW = chalk.hex("#a851e3ff");
const FACE = chalk.hex("#ba81e8ff").bold;

function printBannerWithShadow(ascii: string) {
    const bannerLines = ascii.replace(/\s+$/, "").split("\n");
    const maxLen = Math.max(...bannerLines.map((l) => l.length), 0);
    const rowWidth = maxLen + 2;

    for (const line of bannerLines) {
        console.log(SHADOW(("  " + line).padEnd(rowWidth)));
    }
    process.stdout.write(`\x1b[${bannerLines.length}A`);
    for (const line of bannerLines) {
        console.log(FACE(line.padEnd(rowWidth)));
    }
    console.log();
}

export function printInspectraBanner(): void {
    let ascii: string;
    try {
        ascii = figlet.textSync("INSPECTRA", { font: BANNERFONT });
    } catch {
        try {
            ascii = figlet.textSync("INSPECTRA", { font: "Standard" });
        } catch {
            ascii = "=== INSPECTRA ===";
        }
    }
    printBannerWithShadow(ascii);
}

export async function runWakeup(): Promise<void> {
    printInspectraBanner();

    // Automatically launch first-time setup wizard when run for the first time (e.g. fresh npm install)
    await ensureFirstTimeSetup();

    while (true) {
        const mode = await select({
            message: "Select one mode to start with :",
            options: [
                { value: "cli", label: `${ICONS.mainframe} CLI       ${ICONS.dash} Codebase Audit, Assignment Audit, Ask, Stats & DB` },
                { value: "telegram", label: `${ICONS.telegram} Telegram  ${ICONS.dash} Run interactive Telegram bot remote control` },
                { value: "settings", label: `${ICONS.settings} Settings  ${ICONS.dash} Configure API keys, MVS TK5 ports, timeouts & Telegram` },
                { value: "exit", label: `${ICONS.exit} Exit` },
            ],
        });

        if (isCancel(mode) || mode === "exit") {
            console.log(chalk.dim("\nGoodBye...\n"));
            return;
        }

        if (mode === "cli") {
            console.log(chalk.dim("Starting the CLI..."));
            await runCliMode();
        } else if (mode === "settings") {
            await runSettingsMode();
        } else if (mode === "telegram") {
            const cfg = getConfig();
            if (!cfg.telegram.botToken || !cfg.telegram.ownerId) {
                const openCfg = await confirm({
                    message: "Telegram credentials are not configured yet. Open Settings to configure them now?",
                    initialValue: true,
                });
                if (!isCancel(openCfg) && openCfg) {
                    await runSettingsMode();
                } else {
                    console.log(chalk.yellow("\n  Returning to main menu.\n"));
                }
                continue;
            }
            console.log(chalk.dim("Telegram Bot Activated..."));
            const exitReason = await runTelegramMode();
            if (exitReason === "signal") {
                return;
            }
        }
    }
}
