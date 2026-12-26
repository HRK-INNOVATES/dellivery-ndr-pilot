const assert = require("assert");
const { isValidSlot, validateAddressUpdate, evaluateTurn } = require("../src/policy/engine");
const { redactForAI } = require("../src/privacy/vault");

assert.strictEqual(isValidSlot("2026-12-27", "morning").reason, "SUNDAY_BLOCKED");
assert.strictEqual(isValidSlot("2026-12-28", "morning").ok, true);
assert.strictEqual(validateAddressUpdate({ house_no: "12", landmark: "Near Metro", pincode: "201301" }).ok, true);
assert.strictEqual(validateAddressUpdate({ house_no: "", landmark: "", pincode: "123" }).ok, false);

const rec = { ndr_id: "NDR1", brand: "Wakefit", attempt_no: 1, reason_code: "COD_NOT_READY", cod_amount: 1200, customer: { name: "A", phone: "+919999999999", preferred_language: "hi" }, address: { city: "Noida", pincode: "201301", line1: "Sec 18" } };
const red = redactForAI(rec, "Call me on +919999999999");
assert.strictEqual(red.message.includes("9999999999"), false);

const stopRes = evaluateTurn({ record: rec, text: "STOP", isOptedOut: false, humanTakeover: false, remindersSent: 0 });
assert.strictEqual(stopRes.status, "OPTED_OUT");

console.log("All policy & PII guardrail tests passed.");
