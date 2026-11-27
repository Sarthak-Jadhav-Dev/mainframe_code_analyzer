import chalk from "chalk";
import { select, isCancel } from "@clack/prompts";
import { runAskMode } from "./ask/orcharstrator.ts";
import { runStateModes } from "./stats/orcharstrator.ts";
import { runMainframeMode } from "./mainframe/orcharstrator.ts";
import { runSettingsMode } from "../config/settings.ts";
import { ICONS } from "../terminal_ui/icons.ts";

export async function runCliMode() {
    while (true) {
        const mode = await select({
            message: chalk.hex("#ffffcc").bold("What do you want to do?"),
            options: [
                { value: "Ask",       label: `${ICONS.search} Ask       ${ICONS.dash} read-only Q&A about codebase` },
                { value: "Stats",     label: `${ICONS.stats} Stats     ${ICONS.dash} OpenRouter API key usage` },
                { value: "Mainframe", label: `${ICONS.mainframe} Mainframe ${ICONS.dash} Codebase, Assignment Audit & VSAM DB` },
                { value: "Settings",  label: `${ICONS.settings} Settings  ${ICONS.dash} API keys, MVS TK5 ports, timeouts & Telegram` },
                { value: "Exit",      label: `${ICONS.exit} Exit` },
            ],
        });
        if (isCancel(mode) || mode === "Exit") {
            console.log(chalk.dim("Coming Back..."));
            return;
        }
        if (mode === "Ask") {
            await runAskMode();
        } else if (mode === "Stats") {
            await runStateModes();
        } else if (mode === "Mainframe") {
            await runMainframeMode();
        } else if (mode === "Settings") {
            await runSettingsMode();
        }
    }
}
