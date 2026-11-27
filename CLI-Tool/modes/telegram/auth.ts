import { getConfig } from "../../config/settings.ts";

export const isOwner = (id: number): boolean => {
    const ownerId = (getConfig().telegram.ownerId || process.env.TELEGRAM_OWNER_ID || "").trim();
    return Boolean(ownerId) && String(id) === ownerId;
};
