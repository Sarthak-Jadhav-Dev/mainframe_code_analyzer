import type { Telegraf } from "telegraf";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isOwner } from "./auth.ts";
import { WELCOME } from "./constants.ts";
import { commandArg, escapeHtml } from "./text.ts";
import { runAsk } from "./agent-run.ts";
import { listApiKeys } from "./runstatestelegram.ts";
import {
    runMainframeAudit,
    runTelegramAssignmentAudit,
    sendHistoryOverview,
    sendRecordDetails,
    sendStatusTelemetry,
} from "./mainframe-telegram.ts";
import type { TgCtx } from "./mainframe-telegram.ts";
import { SUPPORTED_EXTENSIONS } from "../mainframe/assignment/document-parser.ts";

type PendingState =
    | { step: "awaiting_audit_path"; timestamp: number }
    | { step: "awaiting_assignment_path"; timestamp: number }
    | { step: "awaiting_assignment_problem"; docPath: string; cleanupAfter: boolean; timestamp: number };

const pendingState = new Map<number, PendingState>();
const lastUsedPaths = new Map<number, string>();

function validateAndResolveDir(rawInput: string): { valid: boolean; resolvedPath: string; error?: string } {
    const clean = rawInput.trim().replace(/^["']|["']$/g, "").trim();
    if (!clean) {
        return { valid: false, resolvedPath: "", error: "Path cannot be empty." };
    }

    const resolved = path.resolve(process.cwd(), clean);
    if (!fs.existsSync(resolved)) {
        return { valid: false, resolvedPath: resolved, error: `Directory does not exist:\n<code>${escapeHtml(resolved)}</code>` };
    }

    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
        return { valid: false, resolvedPath: resolved, error: `Specified path is a file, not a directory:\n<code>${escapeHtml(resolved)}</code>` };
    }

    return { valid: true, resolvedPath: resolved };
}

function validateAndResolveDoc(rawInput: string): { valid: boolean; resolvedPath: string; error?: string } {
    const clean = rawInput.trim().replace(/^["']|["']$/g, "").trim();
    if (!clean) {
        return { valid: false, resolvedPath: "", error: "File path cannot be empty." };
    }

    const resolved = path.resolve(process.cwd(), clean);
    if (!fs.existsSync(resolved)) {
        return { valid: false, resolvedPath: resolved, error: `Document not found:\n<code>${escapeHtml(resolved)}</code>` };
    }

    const ext = path.extname(resolved).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.includes(ext)) {
        return { valid: false, resolvedPath: resolved, error: `Unsupported extension <code>${escapeHtml(ext)}</code>. Only .pdf and .docx are supported.` };
    }

    return { valid: true, resolvedPath: resolved };
}

async function startAudit(ctx: TgCtx, targetPath: string, chatId: number) {
    pendingState.delete(chatId);
    lastUsedPaths.set(chatId, targetPath);

    await ctx.reply(
        `🖥️ Starting Mainframe Codebase Audit\n\n<b>Repo:</b> <code>${escapeHtml(targetPath)}</code>`,
        { parse_mode: "HTML" },
    );
    void runMainframeAudit(ctx, targetPath).catch(console.error);
}

async function promptForDirectory(ctx: TgCtx, chatId: number) {
    pendingState.set(chatId, {
        step: "awaiting_audit_path",
        timestamp: Date.now(),
    });

    const cwd = process.cwd();
    const parent = path.resolve(cwd, "..");
    const lastPath = lastUsedPaths.get(chatId);

    const cwdLabel = path.basename(cwd) || cwd;
    const parentLabel = path.basename(parent) || parent;

    const inlineKeyboard: Array<Array<{ text: string; callback_data: string }>> = [
        [
            { text: `📁 Current: ${cwdLabel}`, callback_data: "audit_dir_cwd" },
            { text: `📁 Parent: ${parentLabel}`, callback_data: "audit_dir_parent" },
        ],
    ];

    if (lastPath && lastPath !== cwd && lastPath !== parent) {
        const lastLabel = path.basename(lastPath) || lastPath;
        inlineKeyboard.push([
            { text: `🔄 Last Used: ${lastLabel}`, callback_data: "audit_dir_last" },
        ]);
    }

    inlineKeyboard.push([
        { text: "❌ Cancel", callback_data: "audit_cancel" },
    ]);

    await ctx.reply(
        [
            `📁 <b>Mainframe Codebase Audit — Choose Directory</b>`,
            ``,
            `Please <b>send the directory path</b> you want to audit:`,
            `• Type an absolute path or <code>.</code> for current workspace`,
            ``,
            `Or tap one of the quick options below:`,
        ].join("\n"),
        {
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: inlineKeyboard },
        },
    );
}

export function registerHandlers(bot: Telegraf) {
    bot.command("start", async (ctx) => {
        if (!isOwner(ctx.chat.id)) return;
        await ctx.reply(WELCOME, { parse_mode: "Markdown" });
    });

    bot.command("ask", async (ctx) => {
        if (!isOwner(ctx.chat.id)) return;
        const q = commandArg(ctx.message.text, "ask");
        if (!q) {
            return ctx.reply("Usage: `/ask <your question>`", { parse_mode: "Markdown" });
        }

        await ctx.reply("🔍 Researching your question…");
        void runAsk(ctx, q).catch(console.error);
    });

    bot.command("stats", async (ctx) => {
        if (!isOwner(ctx.chat.id)) return;
        await ctx.reply("📊 Fetching OpenRouter API-Key stats…");
        void listApiKeys(ctx).catch(console.error);
    });

    bot.command("status", async (ctx) => {
        if (!isOwner(ctx.chat.id)) return;
        void sendStatusTelemetry(ctx).catch(console.error);
    });

    bot.command(["history", "db", "vsam"], async (ctx) => {
        if (!isOwner(ctx.chat.id)) return;
        const rawText = ctx.message.text;
        const cmdName = rawText.slice(1).split(/[\s@]/)[0] || "history";
        const arg = commandArg(rawText, cmdName);
        void sendHistoryOverview(ctx, arg).catch(console.error);
    });

    bot.command("audit", async (ctx) => {
        if (!isOwner(ctx.chat.id)) return;
        const arg = commandArg(ctx.message.text, "audit");

        if (arg) {
            const res = validateAndResolveDir(arg);
            if (!res.valid) {
                await ctx.reply(
                    `❌ <b>Invalid directory provided:</b>\n${res.error}\n\nPlease enter a valid path:`,
                    { parse_mode: "HTML" },
                );
                await promptForDirectory(ctx, ctx.chat.id);
                return;
            }
            await startAudit(ctx, res.resolvedPath, ctx.chat.id);
            return;
        }

        await promptForDirectory(ctx, ctx.chat.id);
    });

    bot.command(["assignment", "assign"], async (ctx) => {
        if (!isOwner(ctx.chat.id)) return;
        const rawText = ctx.message.text;
        const cmdName = rawText.slice(1).split(/[\s@]/)[0] || "assignment";
        const arg = commandArg(rawText, cmdName);

        if (arg) {
            const res = validateAndResolveDoc(arg);
            if (!res.valid) {
                await ctx.reply(
                    `❌ <b>Invalid document:</b>\n${res.error}\n\nSend a valid <code>.pdf</code> / <code>.docx</code> file or path:`,
                    { parse_mode: "HTML" },
                );
                pendingState.set(ctx.chat.id, { step: "awaiting_assignment_path", timestamp: Date.now() });
                return;
            }
            pendingState.set(ctx.chat.id, {
                step: "awaiting_assignment_problem",
                docPath: res.resolvedPath,
                cleanupAfter: false,
                timestamp: Date.now(),
            });
            await ctx.reply(
                `📄 Selected: <code>${escapeHtml(path.basename(res.resolvedPath))}</code>\n\n📝 Please enter the <b>Problem Statement</b> (min 10 chars), or /cancel:`,
                { parse_mode: "HTML" },
            );
            return;
        }

        pendingState.set(ctx.chat.id, { step: "awaiting_assignment_path", timestamp: Date.now() });
        await ctx.reply(
            [
                `📋 <b>Student Assignment Audit</b>`,
                ``,
                `Either <b>upload/send a .pdf or .docx file</b> here, OR reply with the local file path.`,
                `<i>Tip: You can also attach the PDF/DOCX with the problem statement in the caption!</i>`,
            ].join("\n"),
            { parse_mode: "HTML" },
        );
    });

    bot.command(["dir", "pwd"], async (ctx) => {
        if (!isOwner(ctx.chat.id)) return;
        const last = lastUsedPaths.get(ctx.chat.id) || process.cwd();
        await ctx.reply(
            `📂 <b>Target Directory Info</b>\n\n• <b>Current CWD:</b> <code>${escapeHtml(process.cwd())}</code>\n• <b>Last Used:</b> <code>${escapeHtml(last)}</code>\n\nRun /audit to choose or enter a directory.`,
            { parse_mode: "HTML" },
        );
    });

    bot.command("cancel", async (ctx) => {
        if (!isOwner(ctx.chat.id)) return;
        if (pendingState.has(ctx.chat.id)) {
            const existing = pendingState.get(ctx.chat.id);
            if (existing?.step === "awaiting_assignment_problem" && existing.cleanupAfter) {
                try { if (fs.existsSync(existing.docPath)) fs.unlinkSync(existing.docPath); } catch {}
            }
            pendingState.delete(ctx.chat.id);
            await ctx.reply("❌ Active input prompt cancelled.");
        } else {
            await ctx.reply("ℹ️ No active prompt to cancel.");
        }
    });

    // Quick audit callbacks
    bot.action("audit_dir_cwd", async (ctx) => {
        if (!ctx.chat || !isOwner(ctx.chat.id)) return;
        await ctx.answerCbQuery().catch(() => {});
        await startAudit(ctx, process.cwd(), ctx.chat.id);
    });

    bot.action("audit_dir_parent", async (ctx) => {
        if (!ctx.chat || !isOwner(ctx.chat.id)) return;
        await ctx.answerCbQuery().catch(() => {});
        const parentPath = path.resolve(process.cwd(), "..");
        await startAudit(ctx, parentPath, ctx.chat.id);
    });

    bot.action("audit_dir_last", async (ctx) => {
        if (!ctx.chat || !isOwner(ctx.chat.id)) return;
        await ctx.answerCbQuery().catch(() => {});
        const target = lastUsedPaths.get(ctx.chat.id) || process.cwd();
        await startAudit(ctx, target, ctx.chat.id);
    });

    bot.action("audit_cancel", async (ctx) => {
        if (!ctx.chat || !isOwner(ctx.chat.id)) return;
        pendingState.delete(ctx.chat.id);
        await ctx.answerCbQuery("Audit cancelled").catch(() => {});
        await ctx.reply("❌ Audit cancelled.");
    });

    // History filter & inspect callbacks
    bot.action(/^hist_filter:(.+)$/, async (ctx) => {
        if (!ctx.chat || !isOwner(ctx.chat.id)) return;
        await ctx.answerCbQuery().catch(() => {});
        const filterVal = ctx.match[1];
        await sendHistoryOverview(ctx, filterVal === "ALL" ? "" : filterVal);
    });

    bot.action(/^hist_view:(.+)$/, async (ctx) => {
        if (!ctx.chat || !isOwner(ctx.chat.id)) return;
        await ctx.answerCbQuery().catch(() => {});
        await sendRecordDetails(ctx, ctx.match[1]!);
    });

    // Handle uploaded PDF / DOCX documents directly in Telegram
    bot.on("document", async (ctx) => {
        if (!isOwner(ctx.chat.id)) return;
        const doc = ctx.message.document;
        const fileName = doc.file_name || `submission-${Date.now()}.pdf`;
        const ext = path.extname(fileName).toLowerCase();

        if (!SUPPORTED_EXTENSIONS.includes(ext)) {
            await ctx.reply(`⚠️ Unsupported document type <code>${escapeHtml(ext || "(unknown)")}</code>. Please send a <code>.pdf</code> or <code>.docx</code> file.`, { parse_mode: "HTML" });
            return;
        }

        try {
            const link = await bot.telegram.getFileLink(doc.file_id);
            const resp = await fetch(link.href, { signal: AbortSignal.timeout(20_000) });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const buf = Buffer.from(await resp.arrayBuffer());

            const tmpDir = path.join(os.tmpdir(), "inspectra-tg");
            if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
            const localPath = path.join(tmpDir, `${Date.now()}-${path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, "_")}`);
            fs.writeFileSync(localPath, buf);

            const caption = (ctx.message.caption || "").trim();
            if (caption.length >= 10) {
                pendingState.delete(ctx.chat.id);
                void runTelegramAssignmentAudit(ctx, localPath, caption, true).catch(console.error);
            } else {
                pendingState.set(ctx.chat.id, {
                    step: "awaiting_assignment_problem",
                    docPath: localPath,
                    cleanupAfter: true,
                    timestamp: Date.now(),
                });
                await ctx.reply(
                    `📥 Downloaded <code>${escapeHtml(fileName)}</code>.\n\n📝 Please enter the <b>Problem Statement</b> (min 10 chars), or /cancel:`,
                    { parse_mode: "HTML" },
                );
            }
        } catch (err) {
            await ctx.reply(`❌ Failed to download Telegram document: ${escapeHtml(err instanceof Error ? err.message : String(err))}`, { parse_mode: "HTML" });
        }
    });

    // Handle multi-step text responses
    bot.on("text", async (ctx, next) => {
        if (!isOwner(ctx.chat.id)) return;
        const text = ctx.message.text.trim();
        if (text.startsWith("/")) {
            return next();
        }

        const pending = pendingState.get(ctx.chat.id);
        if (!pending) return next();

        if (pending.step === "awaiting_audit_path") {
            const res = validateAndResolveDir(text);
            if (!res.valid) {
                await ctx.reply(
                    `❌ <b>Invalid directory:</b>\n${res.error}\n\nPlease enter a valid path, or /cancel to abort.`,
                    { parse_mode: "HTML" },
                );
                return;
            }
            await startAudit(ctx, res.resolvedPath, ctx.chat.id);
            return;
        }

        if (pending.step === "awaiting_assignment_path") {
            const res = validateAndResolveDoc(text);
            if (!res.valid) {
                await ctx.reply(
                    `❌ <b>Invalid document:</b>\n${res.error}\n\nSend a valid <code>.pdf</code> / <code>.docx</code> file path, upload the file directly, or /cancel.`,
                    { parse_mode: "HTML" },
                );
                return;
            }
            pendingState.set(ctx.chat.id, {
                step: "awaiting_assignment_problem",
                docPath: res.resolvedPath,
                cleanupAfter: false,
                timestamp: Date.now(),
            });
            await ctx.reply(
                `📄 Selected: <code>${escapeHtml(path.basename(res.resolvedPath))}</code>\n\n📝 Please enter the <b>Problem Statement</b> (min 10 chars), or /cancel:`,
                { parse_mode: "HTML" },
            );
            return;
        }

        if (pending.step === "awaiting_assignment_problem") {
            if (text.length < 10) {
                await ctx.reply("⚠️ Please provide a meaningful problem statement (at least 10 characters), or /cancel.");
                return;
            }
            pendingState.delete(ctx.chat.id);
            void runTelegramAssignmentAudit(ctx, pending.docPath, text, pending.cleanupAfter).catch(console.error);
            return;
        }

        return next();
    });
}
