const crypto = require("crypto");

function hashPhone(phone) {
  return crypto.createHash("sha256").update(String(phone || "")).digest("hex").slice(0, 16);
}

function redactForAI(record, messageText = "") {
  const phoneToken = `PHONE_${hashPhone(record.customer?.phone).slice(0, 6)}`;
  const addrToken = `ADDR_${crypto.createHash("sha256").update(String(record.address?.pincode || "")).digest("hex").slice(0, 6)}`;
  return {
    ndr_id: record.ndr_id,
    brand: record.brand,
    attempt_no: record.attempt_no,
    reason_code: record.reason_code,
    cod_amount: record.cod_amount,
    city: record.address?.city || null,
    pincode: record.address?.pincode || null,
    customer_ref: phoneToken,
    address_ref: addrToken,
    message: String(messageText || "").replace(/\+?\d[\d\s-]{8,}/g, "[REDACTED_PHONE]")
  };
}

module.exports = { hashPhone, redactForAI };
