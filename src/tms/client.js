const { buildIdempotencyKey } = require("../policy/engine");

class MockTmsClient {
  constructor({ failRate = 0.25, rateLimitPerMin = 30 } = {}) {
    this.failRate = failRate;
    this.rateLimitPerMin = rateLimitPerMin;
    this.seenKeys = new Map();
    this.serviceablePincodes = new Set(["201301", "600002", "400001", "560038", "641018", "282002", "110001"]);
  }

  checkPincode(pincode) {
    return this.serviceablePincodes.has(String(pincode || "").trim());
  }

  async writeWithRetry(ndrId, action, payload, maxRetries = 3) {
    const key = buildIdempotencyKey(ndrId, action, payload);
    if (this.seenKeys.has(key)) {
      return { ok: true, deduplicated: true, idempotency_key: key, result: this.seenKeys.get(key) };
    }

    let attempt = 0;
    while (attempt <= maxRetries) {
      attempt += 1;
      const shouldFail = Math.random() < this.failRate && attempt <= maxRetries;
      if (shouldFail) {
        await new Promise((r) => setTimeout(r, 25 * attempt));
        continue;
      }
      const record = { ndr_id: ndrId, action, attempts: attempt, status: "COMMITTED" };
      this.seenKeys.set(key, record);
      return { ok: true, deduplicated: false, idempotency_key: key, result: record };
    }
    return { ok: false, deduplicated: false, idempotency_key: key, error: "TMS_500_EXHAUSTED" };
  }
}

module.exports = { MockTmsClient };
