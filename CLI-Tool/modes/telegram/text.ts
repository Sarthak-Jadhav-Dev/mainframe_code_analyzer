export const clip = (text: string, max = 4000) =>
  text.length <= max ? text : text.slice(0, max) + '\n…[truncated]';

export const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const replyMd = (ctx: { reply: (t: string, o?: object) => Promise<unknown> }, text: string) =>
  ctx.reply(clip(text), { parse_mode: 'Markdown' });

/** Text after `/name …` */
export function commandArg(fullText: string, name: string): string {
  return fullText.replace(new RegExp(`^/${name}(?:@\\w+)?\\s*`, 'i'), '').trim();
}
