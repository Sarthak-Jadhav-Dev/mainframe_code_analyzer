#!/usr/bin/env node

// 1. Ensure Windows Console environment is UTF-8 and Unicode-ready BEFORE any UI packages are loaded
if (process.platform === "win32") {
    if (!process.env.TERM) {
        process.env.TERM = "xterm-256color";
    }
    const isBun = typeof (globalThis as any).Bun !== "undefined";
    let utf8Ready = false;

    if (isBun) {
        try {
            const ffiMod = "bun:ffi";
            const { dlopen, FFIType } = await import(ffiMod);
            const kernel32 = dlopen("kernel32.dll", {
                SetConsoleOutputCP: { args: [FFIType.u32], returns: FFIType.bool },
                SetConsoleCP: { args: [FFIType.u32], returns: FFIType.bool },
            });
            kernel32.symbols.SetConsoleOutputCP(65001);
            kernel32.symbols.SetConsoleCP(65001);
            utf8Ready = true;
        } catch {
            utf8Ready = false;
        }
    }

    if (!utf8Ready) {
        try {
            const { execSync } = await import("node:child_process");
            execSync("chcp 65001", { stdio: "ignore" });
        } catch {}
    }
}

import { Command } from "commander";
import { loadAndHydrateConfig, runSetupWizard, runSettingsMode, ensureFirstTimeSetup } from "./config/settings.ts";

// Hydrate persistent ~/.inspectra/config.json & .env before dispatching any command
loadAndHydrateConfig();

const program = new Command();

program
    .name("inspectra")
    .description("Inspectra - Mainframe Codebase & Assignment Auditor CLI (Hercules TK5 + AI)")
    .version("1.0.0")
    .action(async () => {
        const { runWakeup } = await import("./terminal_ui/wakeup.ts");
        await runWakeup();
    });

program
    .command("wakeup")
    .description("Launch interactive Inspectra experience")
    .action(async () => {
        const { runWakeup } = await import("./terminal_ui/wakeup.ts");
        await runWakeup();
    });

program
    .command("cli")
    .description("Go directly to interactive CLI menu")
    .action(async () => {
        await ensureFirstTimeSetup();
        const { runCliMode } = await import("./modes/cli.ts");
        await runCliMode();
    });

program
    .command("setup")
    .description("Run the first-time setup wizard (API keys, MVS TK5 ports, timeouts)")
    .action(async () => {
        await runSetupWizard(true);
    });

program
    .command("settings")
    .description("Open interactive Settings & MVS TK5 connection manager")
    .action(async () => {
        await runSettingsMode();
    });

program
    .command("telegram")
    .description("Start Telegram bot remote-control mode")
    .action(async () => {
        await ensureFirstTimeSetup();
        const { runTelegramMode } = await import("./modes/telegram/index.ts");
        await runTelegramMode();
    });

program
    .command("bridge")
    .description("Start 3270 TSO Panel Bridge daemon for live MVS TK5 control")
    .option("--install-panel", "Install/refresh HERC01.EXEC(INSPANEL) on TK5 before starting")
    .action(async (opts: { installPanel?: boolean }) => {
        await ensureFirstTimeSetup();
        const { runBridgeMode } = await import("./modes/mainframe/bridge.ts");
        await runBridgeMode({ installPanel: Boolean(opts.installPanel), nonInteractive: true });
    });

try {
    await program.parseAsync(process.argv);
} catch (err) {
    console.error("Inspectra exited with error:", err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
}
