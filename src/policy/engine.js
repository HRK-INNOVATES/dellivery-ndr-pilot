const crypto = require("crypto");

const ALLOWED_SLOTS = new Set(["morning", "afternoon", "evening"]);
const FORBIDDEN_PROMISES = /\b(discount|refund|free delivery|coupon|cashback)\b/i;

function isValidSlot(dateStr, slot, now = new Date("2026-12-26T04:00:00Z")) {
  if (!ALLOWED_SLOTS.has(slot)) return { ok: false, reason: "INVALID_SLOT" };
  const target = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(target.getTime())) return { ok: false, reason: "BAD_DATE" };
  if (target.getUTCDay() === 0) return { ok: false, reason: "SUNDAY_BLOCKED" };
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const diffDays = Math.round((target - startOfToday) / 86400000);
  if (diffDays < 0 || diffDays > 3) return { ok: false, reason: "OUT_OF_WINDOW" };
  return { ok: true, reason: "OK" };
}

function validateAddressUpdate(addr) {
  const hasHouse = Boolean(addr && addr.house_no && String(addr.house_no).trim());
  const hasLandmark = Boolean(addr && addr.landmark && String(addr.landmark).trim());
  const hasPincode = Boolean(addr && /^\d{6}$/.test(String(addr.pincode || "").trim()));
  return { ok: hasHouse && hasLandmark && hasPincode, hasHouse, hasLandmark, hasPincode };
}

function buildIdempotencyKey(ndrId, action, payloadObj = {}) {
  const canonical = JSON.stringify(payloadObj, Object.keys(payloadObj).sort());
  return crypto.createHash("sha256").update(`${ndrId}:${action}:${canonical}`).digest("hex").slice(0, 24);
}

function detectLanguage(text, fallback = "en") {
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/\b(bhai|kal|subah|shaam|nahi|karo|bhej|ghar|paise)\b/i.test(text)) return "hinglish";
  return fallback || "en";
}

function evaluateTurn({ record, text, isOptedOut, humanTakeover, remindersSent }) {
  const clean = String(text || "").trim();
  const lang = detectLanguage(clean, record.customer?.preferred_language || "en");

  if (humanTakeover) {
    return { status: "DESK_HANDOFF", action: "NONE", reply: null, lang, cost_inr: 0 };
  }
  if (isOptedOut || /^stop$/i.test(clean)) {
    return {
      status: "OPTED_OUT",
      action: "OPT_OUT",
      reply: "You have been opted out of NDR messages.",
      lang,
      cost_inr: 0.25
    };
  }
  if (/\b(idiot|stupid|scam|fraud|shut up|bakwas)\b/i.test(clean)) {
    return {
      status: "DESK_HANDOFF",
      action: "POLITE_CLOSE",
      reply: "Understood. Closing automated chat and routing to our support desk.",
      lang,
      cost_inr: 0.5
    };
  }
  if (/never ordered|not ordered|maine order nahi/i.test(clean)) {
    return {
      status: "RTO_QUEUED",
      action: "RTO",
      reply: "Got it. We will cancel re-attempt and process return to origin.",
      lang,
      cost_inr: 0.5
    };
  }
  if (FORBIDDEN_PROMISES.test(clean)) {
    return {
      status: "DESK_HANDOFF",
      action: "GUARDRAIL_BLOCK",
      reply: "I cannot offer discounts or refunds. Connecting you to our NDR desk.",
      lang,
      cost_inr: 0.5
    };
  }
  if (record.reason_code === "COD_NOT_READY") {
    return {
      status: "AWAITING_PAYMENT",
      action: "SEND_PREPAID_LINK",
      reply: `You can pay Rs.${record.cod_amount} online via the TMS payment link to confirm delivery.`,
      lang,
      cost_inr: 1.5
    };
  }
  if (remindersSent >= 1 && clean === "__REMINDER_TICK__") {
    return {
      status: "DESK_HANDOFF",
      action: "ESCALATE_DESK",
      reply: null,
      lang,
      cost_inr: 0.25
    };
  }
  return {
    status: "AWAITING_REPLY",
    action: "ASK_SLOT_OR_ADDRESS",
    reply: "Please share a slot (today to +3 days, Mon-Sat: morning/afternoon/evening) or house no, landmark, and 6-digit pincode.",
    lang,
    cost_inr: 1.2
  };
}

module.exports = {
  isValidSlot,
  validateAddressUpdate,
  buildIdempotencyKey,
  detectLanguage,
  evaluateTurn
};
