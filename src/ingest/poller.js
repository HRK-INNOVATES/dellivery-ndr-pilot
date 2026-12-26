const fs = require("fs");

function loadSampleFeed(filePath) {
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) return [];
  const seen = new Set();
  const records = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const item = JSON.parse(line);
    const dedupeKey = `${item.ndr_id}:${item.attempt_no}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    records.push(item);
  }
  return records;
}

function paginate(records, page = 1, pageSize = 50) {
  const start = (page - 1) * pageSize;
  return {
    page,
    page_size: pageSize,
    total: records.length,
    items: records.slice(start, start + pageSize)
  };
}

module.exports = { loadSampleFeed, paginate };
