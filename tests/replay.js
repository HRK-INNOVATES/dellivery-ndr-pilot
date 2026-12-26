const path = require("path");
const { loadSampleFeed } = require("../src/ingest/poller");
const { evaluateTurn } = require("../src/policy/engine");
const { MockTmsClient } = require("../src/tms/client");

(async () => {
  const records = loadSampleFeed(path.join(__dirname, "../data/sample_ndr.jsonl"));
  const tms = new MockTmsClient({ failRate: 0.3 });
  const results = [];

  for (const r of records) {
    const simulatedText =
      r.reason_code === "CUSTOMER_REFUSED" ? "I never ordered this" :
      r.ndr_id === "NDRSAMPLE00001" ? "STOP" : "Please reschedule";
    const decision = evaluateTurn({
      record: r,
      text: simulatedText,
      isOptedOut: false,
      humanTakeover: false,
      remindersSent: 0
    });
    const tmsWrite = await tms.writeWithRetry(r.ndr_id, decision.action, { lang: decision.lang });
    results.push({ ndr_id: r.ndr_id, status: decision.status, key: tmsWrite.idempotency_key, ok: tmsWrite.ok });
  }

  console.table(results);
})();
