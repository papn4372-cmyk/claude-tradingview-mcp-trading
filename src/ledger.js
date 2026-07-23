/**
 * Ledger — every durable record the bot writes:
 *   - trades.csv          human/tax-facing record (open, close, blocked)
 *   - safety-check-log.json  full machine decision log (audit trail)
 *   - health.json         harness heartbeat (last run status for monitoring)
 *
 * trades.csv now records realized PnL on closes — the number that actually
 * matters at tax time — which the buy-only original could never produce.
 */

import { readFileSync, writeFileSync, existsSync, appendFileSync } from "fs";

export const CSV_FILE = "trades.csv";
export const LOG_FILE = "safety-check-log.json";
export const HEALTH_FILE = "health.json";

export const CSV_HEADERS = [
  "Date", "Time (UTC)", "Exchange", "Symbol", "Action", "Side",
  "Quantity", "Price", "Total USD", "Fee (est.)", "Realized PnL",
  "Order ID", "Mode", "Notes",
].join(",");

const FUNNY_NOTE =
  `,,,,,,,,,,,,"NOTE","Hey, if you're at this stage of the video, you must be enjoying it... perhaps you could hit subscribe now? :)"`;

export function initCsv(path = CSV_FILE) {
  if (!existsSync(path)) {
    writeFileSync(path, CSV_HEADERS + "\n" + FUNNY_NOTE + "\n");
  }
}

function csvRow(fields) {
  return fields
    .map((f) => {
      const s = f == null ? "" : String(f);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    })
    .join(",");
}

// Append one row. `entry` describes what happened; fields not relevant are blank.
export function writeCsvRow(entry, path = CSV_FILE) {
  if (!existsSync(path)) writeFileSync(path, CSV_HEADERS + "\n");
  const now = new Date(entry.timestamp);
  appendFileSync(
    path,
    csvRow([
      now.toISOString().slice(0, 10),
      now.toISOString().slice(11, 19),
      entry.exchange || "BitGet",
      entry.symbol,
      entry.action, // OPEN | CLOSE | BLOCKED
      entry.side || "",
      entry.quantity ?? "",
      entry.price != null ? entry.price.toFixed(2) : "",
      entry.totalUSD != null ? entry.totalUSD.toFixed(2) : "",
      entry.fee != null ? entry.fee.toFixed(4) : "",
      entry.pnl != null ? entry.pnl.toFixed(2) : "",
      entry.orderId || "",
      entry.mode, // PAPER | LIVE | BLOCKED
      entry.notes || "",
    ]) + "\n",
  );
}

export function loadDecisionLog(path = LOG_FILE) {
  if (!existsSync(path)) return { runs: [] };
  try {
    const l = JSON.parse(readFileSync(path, "utf8"));
    return { runs: l.runs || l.trades || [] };
  } catch {
    return { runs: [] };
  }
}

export function appendDecisionLog(runRecord, path = LOG_FILE) {
  const log = loadDecisionLog(path);
  log.runs.push(runRecord);
  // keep the file bounded — last 500 runs is plenty of audit trail
  if (log.runs.length > 500) log.runs = log.runs.slice(-500);
  writeFileSync(path, JSON.stringify(log, null, 2));
}

// Heartbeat the harness writes every run so silent failures become visible.
export function writeHealth(health, path = HEALTH_FILE) {
  writeFileSync(path, JSON.stringify(health, null, 2));
}

export function readHealth(path = HEALTH_FILE) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}
