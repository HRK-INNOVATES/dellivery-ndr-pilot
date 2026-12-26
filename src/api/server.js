const http = require("http");
const path = require("path");
const fs = require("fs");
const { loadSampleFeed } = require("../ingest/poller");
const { hashPhone, redactForAI } = require("../privacy/vault");
const { evaluateTurn, isValidSlot, validateAddressUpdate } = require("../policy/engine");
const { MockTmsClient } = require("../tms/client");

const PORT = process.env.PORT || 3000;
const records = loadSampleFeed(path.join(__dirname, "../../data/sample_ndr.jsonl"));
const tms = new MockTmsClient({ failRate: 0.2 });

const state = new Map();
const optOuts = new Set();

for (const r of records) {
  state.set(r.ndr_id, {
    record: r,
    status: "OUTREACH_SENT",
    reminders_sent: 0,
    human_takeover: false,
    cost_inr: 0.8,
    messages: [
      { sender: "bot", text: `Hi ${r.customer.name}, your ${r.brand} COD order (${r.awb}) had a delivery attempt issue (${r.reason_code}).` }
    ]
  });
}

function sendJson(res, code, data) {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (req.method === "GET" && url.pathname === "/") {
    const html = fs.readFileSync(path.join(__dirname, "../../web/index.html"), "utf8");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(html);
  }

  if (req.method === "GET" && url.pathname === "/api/queue") {
    const items = Array.from(state.values()).map((s) => ({
      ndr_id: s.record.ndr_id,
      awb: s.record.awb,
      brand: s.record.brand,
      reason_code: s.record.reason_code,
      cod_amount: s.record.cod_amount,
      status: s.status,
      human_takeover: s.human_takeover,
      cost_inr: Number(s.cost_inr.toFixed(2)),
      messages: s.messages
    }));
    const rescued = items.filter((i) => i.status === "RESOLVED" || i.status === "AWAITING_PAYMENT").length;
    const totalCost = items.reduce((acc, i) => acc + i.cost_inr, 0);
    const costPerRescue = rescued > 0 ? Number((totalCost / rescued).toFixed(2)) : 0;
    return sendJson(res, 200, {
      summary: {
        total: items.length,
        rescued,
        rto: items.filter((i) => i.status === "RTO_QUEUED").length,
        handoff: items.filter((i) => i.status === "DESK_HANDOFF").length,
        opted_out: items.filter((i) => i.status === "OPTED_OUT").length,
        cost_per_rescue_inr: costPerRescue,
        avoided_rto_value_inr: rescued * 175
      },
      items
    });
  }

  if (req.method === "POST" && url.pathname === "/api/message") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      const { ndr_id, text, slot_date, slot_name, address } = JSON.parse(body || "{}");
      const entry = state.get(ndr_id);
      if (!entry) return sendJson(res, 404, { error: "NOT_FOUND" });

      const phoneHash = hashPhone(entry.record.customer.phone);
      entry.messages.push({ sender: "customer", text });

      if (/^stop$/i.test(String(text || "").trim())) {
        optOuts.add(phoneHash);
      }

      if (slot_date && slot_name) {
        const slotCheck = isValidSlot(slot_date, slot_name);
        if (!slotCheck.ok) {
          entry.messages.push({ sender: "bot", text: `Slot rejected (${slotCheck.reason}). Choose Mon-Sat within today to +3 days.` });
          return sendJson(res, 200, { ok: true, status: entry.status });
        }
        const tmsRes = await tms.writeWithRetry(ndr_id, "RESCHEDULE", { slot_date, slot_name });
        entry.status = "RESOLVED";
        entry.messages.push({ sender: "bot", text: `Rescheduled for ${slot_date} (${slot_name}). Key: ${tmsRes.idempotency_key}` });
        return sendJson(res, 200, { ok: true, status: entry.status, tms: tmsRes });
      }

      if (address) {
        const check = validateAddressUpdate(address);
        const serviceable = tms.checkPincode(address.pincode);
        if (!check.ok || !serviceable) {
          entry.messages.push({ sender: "bot", text: "Need valid house no, landmark, and serviceable 6-digit pincode." });
          return sendJson(res, 200, { ok: true, status: entry.status });
        }
        const tmsRes = await tms.writeWithRetry(ndr_id, "ADDRESS_UPDATE", address);
        entry.status = "RESOLVED";
        entry.messages.push({ sender: "bot", text: `Address updated. Key: ${tmsRes.idempotency_key}` });
        return sendJson(res, 200, { ok: true, status: entry.status, tms: tmsRes });
      }

      const redactedPromptPreview = redactForAI(entry.record, text);
      const decision = evaluateTurn({
        record: entry.record,
        text,
        isOptedOut: optOuts.has(phoneHash),
        humanTakeover: entry.human_takeover,
        remindersSent: entry.reminders_sent
      });

      entry.status = decision.status;
      entry.cost_inr += decision.cost_inr;
      if (decision.action !== "NONE") {
        await tms.writeWithRetry(ndr_id, decision.action, { lang: decision.lang });
      }
      if (decision.reply) {
        entry.messages.push({ sender: "bot", text: decision.reply });
      }
      return sendJson(res, 200, { ok: true, decision, redacted_ai_payload: redactedPromptPreview });
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/takeover") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const { ndr_id, takeover } = JSON.parse(body || "{}");
      const entry = state.get(ndr_id);
      if (!entry) return sendJson(res, 404, { error: "NOT_FOUND" });
      entry.human_takeover = Boolean(takeover);
      entry.status = entry.human_takeover ? "DESK_HANDOFF" : "AWAITING_REPLY";
      return sendJson(res, 200, { ok: true, human_takeover: entry.human_takeover });
    });
    return;
  }

  sendJson(res, 404, { error: "ROUTE_NOT_FOUND" });
});

server.listen(PORT, () => {
  console.log(`Dellivery NDR Desk Console running at http://localhost:${PORT}`);
});
