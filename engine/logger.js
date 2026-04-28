/**
 * Logger — writes every bot decision to:
 *   trades.csv        (tax-ready, open in Excel/Sheets)
 *   decisions.json    (full decision log with indicator values)
 */

import { readFileSync, writeFileSync, appendFileSync, existsSync } from "fs";

const CSV_FILE = "trades.csv";
const LOG_FILE = "decisions.json";
const LOG_RETENTION_DAYS = 90;
const EXCHANGE_FEE_RATE = 0.001; // 0.1% taker fee estimate

const CSV_HEADERS = [
  "Date", "Time (UTC)", "Exchange", "Symbol", "Side",
  "Quantity", "Price", "Total USD", "Fee (est.)", "Net Amount",
  "Order ID", "Mode", "Notes",
].join(",");

// ─── Initialization ───────────────────────────────────────────────────────────

export function initCsv() {
  if (!existsSync(CSV_FILE)) {
    writeFileSync(CSV_FILE, CSV_HEADERS + "\n");
    console.log(`📄 Created ${CSV_FILE} — open in Google Sheets or Excel to track trades.`);
  }
}

// ─── Decision log (JSON) ──────────────────────────────────────────────────────

function loadLog() {
  try {
    return JSON.parse(readFileSync(LOG_FILE, "utf8"));
  } catch {
    return { decisions: [] };
  }
}

function saveLog(log) {
  writeFileSync(LOG_FILE, JSON.stringify(log, null, 2));
}

function pruneLog(log) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - LOG_RETENTION_DAYS);
  const before = log.decisions.length;
  log.decisions = log.decisions.filter((d) => new Date(d.timestamp) >= cutoff);
  const pruned = before - log.decisions.length;
  if (pruned > 0)
    console.log(`  Pruned ${pruned} old log entries (>${LOG_RETENTION_DAYS} days)`);
}

// ─── Trade counting ───────────────────────────────────────────────────────────

export function countTodaysTrades(paperTrading) {
  const log = loadLog();
  const today = new Date().toISOString().slice(0, 10);
  return log.decisions.filter(
    (d) =>
      d.timestamp.startsWith(today) &&
      d.orderPlaced &&
      d.paperTrading === paperTrading,
  ).length;
}

// ─── Log a decision ───────────────────────────────────────────────────────────

/**
 * entry = {
 *   type:         "entry" | "exit" | "blocked" | "skipped"
 *   symbol, side, price, tradeSize, orderId, paperTrading,
 *   conditions:   [{ label, pass, actual, required }]
 *   reason:       string (for exits/blocks)
 *   indicators:   context map
 *   error:        string (if order failed)
 * }
 */
export function logDecision(entry) {
  const log = loadLog();
  pruneLog(log);
  log.decisions.push({ timestamp: new Date().toISOString(), ...entry });
  saveLog(log);
  writeCsvRow(entry);
}

// ─── CSV row ──────────────────────────────────────────────────────────────────

function writeCsvRow(entry) {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const time = now.toISOString().slice(11, 19);

  let side = "", quantity = "", totalUSD = "", fee = "", netAmount = "", orderId = "", mode = "", notes = "";

  if (entry.type === "blocked" || entry.type === "skipped") {
    orderId = "BLOCKED";
    mode = "BLOCKED";
    notes = entry.reason ?? "Conditions not met";
  } else {
    side = entry.side === "sell" ? "SELL" : "BUY";
    if (entry.type === "exit") side = entry.originalSide === "buy" ? "SELL" : "BUY";
    quantity = entry.price > 0 ? (entry.tradeSize / entry.price).toFixed(6) : "";
    totalUSD = entry.tradeSize?.toFixed(2) ?? "";
    fee = ((entry.tradeSize ?? 0) * EXCHANGE_FEE_RATE).toFixed(4);
    netAmount = ((entry.tradeSize ?? 0) - parseFloat(fee)).toFixed(2);
    orderId = entry.orderId ?? "";
    mode = entry.paperTrading ? "PAPER" : "LIVE";
    notes = entry.error ? `Error: ${entry.error}` : (entry.reason ?? "All conditions met");
  }

  const row = [
    date, time, entry.exchange ?? "BitGet", entry.symbol ?? "",
    side, quantity, entry.price?.toFixed(2) ?? "",
    totalUSD, fee, netAmount, orderId, mode, `"${notes}"`,
  ].join(",");

  appendFileSync(CSV_FILE, row + "\n");
}

// ─── Tax summary ──────────────────────────────────────────────────────────────

export function printTaxSummary() {
  if (!existsSync(CSV_FILE)) {
    console.log("No trades.csv found — no trades have been recorded yet.");
    return;
  }

  const lines = readFileSync(CSV_FILE, "utf8").trim().split("\n");
  const rows = lines.slice(1).map(parseCSVLine);

  let liveCount = 0, paperCount = 0, blockedCount = 0;
  let totalVolume = 0, totalFees = 0;

  for (const r of rows) {
    const m = r[11];
    if (m === "LIVE") { liveCount++; totalVolume += parseFloat(r[7] || 0); totalFees += parseFloat(r[8] || 0); }
    else if (m === "PAPER") paperCount++;
    else if (m === "BLOCKED") blockedCount++;
  }

  console.log("\n── Tax Summary ──────────────────────────────────────────\n");
  console.log(`  Total decisions logged : ${rows.length}`);
  console.log(`  Live trades executed   : ${liveCount}`);
  console.log(`  Paper trades           : ${paperCount}`);
  console.log(`  Blocked by safety check: ${blockedCount}`);
  console.log(`  Total volume (USD)     : $${totalVolume.toFixed(2)}`);
  console.log(`  Total fees paid (est.) : $${totalFees.toFixed(4)}`);
  console.log(`\n  Full record: ${CSV_FILE}`);
  console.log("─────────────────────────────────────────────────────────\n");
}

// Quote-aware CSV parser
function parseCSVLine(line) {
  const fields = [];
  let inQuotes = false, field = "";
  for (const ch of line) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === "," && !inQuotes) { fields.push(field); field = ""; }
    else field += ch;
  }
  fields.push(field);
  return fields;
}
