import { Telegraf } from "telegraf";
import readline from "node:readline";
import chalk from "chalk";
import { WELCOME } from "./constants.ts";
import { registerHandlers } from "./handlers.ts";
import { getConfig } from "../../config/settings.ts";

const CYAN   = chalk.hex("#00d4ff");
const GREEN  = chalk.hex("#4ade80");
const YELLOW = chalk.hex("#facc15");
const RED    = chalk.hex("#f87171");
const DIM    = chalk.dim;

function printTelegramExitBanner(reasonLabel: string) {
    const lineText = `Status: ${reasonLabel}`;
    const innerWidth = Math.max(52, lineText.length + 2);
    const bar = "─".repeat(innerWidth + 2);
    console.log();
    console.log(CYAN(`  ╭${bar}╮`));
    console.log(CYAN("  │  ") + GREEN.bold("👋 Telegram Mode exited cleanly.".padEnd(innerWidth)) + CYAN("│"));
    console.log(CYAN("  │  ") + DIM(lineText.padEnd(innerWidth)) + CYAN("│"));
    console.log(CYAN(`  ╰${bar}╯`));
    console.log();
}

export type TelegramExitReason = "signal" | "user_exit" | "missing_config" | "error";

export async function runTelegramMode(): Promise<TelegramExitReason> {
    const cfg = getConfig();
    const botToken = (cfg.telegram.botToken || process.env.TELEGRAM_BOT_TOKEN || "").trim();
    const ownerId = (cfg.telegram.ownerId || process.env.TELEGRAM_OWNER_ID || "").trim();

    if (!botToken || !ownerId) {
        console.log();
        console.log(YELLOW("  ⚠ Telegram Bot credentials are not configured yet."));
        console.log(DIM("    Configure TELEGRAM_BOT_TOKEN and TELEGRAM_OWNER_ID in Settings (or ~/.inspectra/config.json).\n"));
        printTelegramExitBanner("Missing Telegram credentials — configure in Settings");
        return "missing_config";
    }

    const bot = new Telegraf(botToken);
    registerHandlers(bot);

    console.log(GREEN("\n  📱 Starting Telegram Mode…"));

    try {
        await bot.telegram.sendMessage(ownerId, WELCOME, { parse_mode: "Markdown" });
    } catch (err) {
        console.log(YELLOW(`  ⚠ Could not send startup greeting to Owner ID (${ownerId}): ${err instanceof Error ? err.message : String(err)}`));
    }

    let botStarted = false;
    let isStopping = false;

    // Register global Telegraf error handler so mid-session network blips never throw uncaught errors
    bot.catch((err) => {
        if (!isStopping) {
            console.log(YELLOW(`\n  ⚠ Telegram handler warning: ${err instanceof Error ? err.message : String(err)}`));
        }
    });

    return await new Promise<TelegramExitReason>((resolve) => {
        let rl: readline.Interface | null = null;

        const shutdown = (reason: string, code: TelegramExitReason) => {
            if (isStopping) return;
            isStopping = true;

            process.removeListener("SIGINT", onSigInt);
            process.removeListener("SIGTERM", onSigTerm);

            if (rl) {
                try {
                    rl.close();
                } catch {}
                rl = null;
            }

            // Safely stop polling ONLY if launch actually started polling (prevents Telegraf "Bot is not running!" crash)
            if (botStarted) {
                try {
                    bot.stop(reason);
                } catch {
                    // Ignore already-stopped / mid-poll stop exceptions
                }
            }

            // Force zero exit code on Ctrl+C / SIGINT so runtime exits cleanly without error messages
            process.exitCode = 0;
            printTelegramExitBanner(reason === "SIGINT" ? "Stopped via Ctrl+C (SIGINT)" : reason);
            resolve(code);
        };

        const onSigInt = () => shutdown("SIGINT", "signal");
        const onSigTerm = () => shutdown("SIGTERM", "signal");

        process.once("SIGINT", onSigInt);
        process.once("SIGTERM", onSigTerm);

        // Also let the user type 'exit', 'quit', or 'q' cleanly
        try {
            rl = readline.createInterface({ input: process.stdin, output: process.stdout });
            rl.on("SIGINT", () => shutdown("SIGINT", "signal"));
            rl.on("line", (line) => {
                const cmd = line.trim().toLowerCase();
                if (cmd === "exit" || cmd === "quit" || cmd === "q") {
                    shutdown("User requested exit", "user_exit");
                }
            });
        } catch {
            // Non-TTY stdin fallback
        }

        bot.launch({ dropPendingUpdates: true }, () => {
            botStarted = true;
            console.log(GREEN("  ✓ Bot launched & waiting for Telegram messages…"));
            console.log(DIM("  Commands enabled: /ask, /stats, /audit, /assignment, /history, /status, /dir"));
            console.log(DIM("  Type 'exit' (or press Ctrl+C) to stop Telegram Mode cleanly.\n"));
        }).catch((err) => {
            if (!isStopping) {
                console.log(RED(`\n  ✗ Telegram connection ended: ${err instanceof Error ? err.message : String(err)}`));
                shutdown("Telegram connection closed", "error");
            }
        });
    });
}
