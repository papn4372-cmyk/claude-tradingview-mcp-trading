/**
 * Claude Trading Bot — orchestrator / harness.
 *
 * Per run it: acquires a lock (no double-fires), fans out market-data fetches
 * across the watchlist, then for each symbol manages the control loop —
 * exit an open position if its rules say so, otherwise consider a new entry
 * subject to the risk gates — and finally writes a health heartbeat so a
 * silent failure is always visible.
 *
 *   node bot.js                 run once (paper by default)
 *   node bot.js --tax-summary   print the tax/PnL summary
 *   node bot.js --backtest      backtest the strategy on historical candles
 *   node bot.js --check         validate config coherence and exit
 */

import { loadConfig } from "./src/config.js";
import { fetchCandles } from "./src/market.js";
import { computeSnapshot, evaluateEntry, evaluateExit, bracketFor, realizedPnl } from "./src/strategy.js";
import { canOpen, positionSizeUSD, directionAllowed } from "./src/risk.js";
import { placeOrder, openingSide, closingSide } from "./src/exchange.js";
import { loadState, saveState, getOpen, openPosition, closePosition } from "./src/positions.js";
import { initCsv, writeCsvRow, appendDecisionLog, writeHealth, CSV_FILE } from "./src/ledger.js";
import { notify } from "./src/notify.js";
import { acquireLock, releaseLock } from "./src/lock.js";
import { runBacktest } from "./src/backtest.js";
import { runChecks } from "./scripts/check.js";
import { existsSync, writeFileSync, readFileSync } from "fs";

const line = (s = "") => console.log(s);
const rule = () => line("═".repeat(59));

// ── Onboarding guard (local convenience; harmless in the cloud) ──────────────
function checkOnboarding() {
  if (!existsSync(".env") && !process.env.BITGET_API_KEY) {
    writeFileSync(
      ".env",
      [
        "BITGET_API_KEY=",
        "BITGET_SECRET_KEY=",
        "BITGET_PASSPHRASE=",
        "PORTFOLIO_VALUE_USD=1000",
        "MAX_TRADE_SIZE_USD=100",
        "MAX_TRADES_PER_DAY=3",
        "PAPER_TRADING=true",
      ].join("\n") + "\n",
    );
    line("\n⚠️  No .env found — created one. Fill in your credentials, then re-run: node bot.js\n");
    process.exit(0);
  }
}

// ── One symbol's control loop. Returns an action record; never throws. ───────
export async function processSymbol(symbol, candles, config, state, now = Date.now()) {
  const snap = computeSnapshot(candles, config.rules.signals, now);
  const base = { symbol, price: snap.price, indicators: snap, timestamp: new Date(now).toISOString() };

  if (snap.ema == null || snap.vwap == null || snap.rsi == null) {
    line(`  ${symbol}: not enough data for indicators — skipping`);
    return { ...base, action: "skip", detail: "insufficient data" };
  }
  line(`  ${symbol}: price ${snap.price.toFixed(2)} | EMA ${snap.ema.toFixed(2)} | VWAP ${snap.vwap.toFixed(2)} | RSI ${snap.rsi.toFixed(2)}`);

  const held = getOpen(state, symbol);

  // ---- Exit loop: manage an open position first ----
  if (held) {
    const { exit, reason } = evaluateExit(held, snap, config.rules.signals);
    if (!exit) {
      line(`  ${symbol}: holding ${held.side} from ${held.entryPrice.toFixed(2)} — no exit trigger`);
      return { ...base, action: "hold", side: held.side };
    }
    const fill = await placeOrder(
      { config, symbol, side: closingSide(held.side), sizeUSD: held.sizeUSD, price: snap.price },
    );
    const pnl = realizedPnl(held.side, held.entryPrice, fill.price, held.qty);
    closePosition(state, symbol, { exitPrice: fill.price, pnl, reason, timestamp: base.timestamp, orderId: fill.orderId });
    writeCsvRow({
      timestamp: base.timestamp, symbol, action: "CLOSE", side: held.side.toUpperCase(),
      quantity: held.qty, price: fill.price, totalUSD: held.sizeUSD, fee: fill.fee, pnl,
      orderId: fill.orderId, mode: config.paperTrading ? "PAPER" : "LIVE", notes: reason,
    });
    line(`  ${symbol}: 🔴 CLOSED ${held.side} — ${reason} — PnL $${pnl.toFixed(2)}`);
    await notify(config.notifyWebhook, { type: "exit", symbol, side: held.side, price: fill.price, pnl, reason });
    return { ...base, action: "exit", side: held.side, pnl, reason };
  }

  // ---- Entry loop: only if no position and risk gates allow ----
  const gate = canOpen({ state, config, symbol, now });
  const entry = evaluateEntry(snap, config.rules.signals);

  if (!entry.direction) {
    line(`  ${symbol}: no entry (${entry.bias})`);
    return { ...base, action: "no-entry", bias: entry.bias, conditions: entry.conditions };
  }

  const dir = directionAllowed(entry.direction, config.tradeMode);
  if (!dir.allowed) {
    line(`  ${symbol}: 🚫 ${dir.reason}`);
    return { ...base, action: "skip-direction", detail: dir.reason };
  }
  if (!gate.allowed) {
    line(`  ${symbol}: 🚫 signal present but blocked — ${gate.reason}`);
    writeCsvRow({
      timestamp: base.timestamp, symbol, action: "BLOCKED", side: entry.direction.toUpperCase(),
      price: snap.price, mode: "BLOCKED", notes: gate.reason,
    });
    if (/circuit breaker/.test(gate.reason)) {
      await notify(config.notifyWebhook, { type: "circuit_breaker", symbol, reason: gate.reason });
    }
    return { ...base, action: "blocked", direction: entry.direction, reason: gate.reason };
  }

  // All clear — open the position.
  const sizeUSD = positionSizeUSD(config);
  const fill = await placeOrder({ config, symbol, side: openingSide(entry.direction), sizeUSD, price: snap.price });
  const { stopLoss, takeProfit } = bracketFor(entry.direction, fill.price, config.rules.risk);
  openPosition(state, {
    symbol, side: entry.direction, entryPrice: fill.price, qty: fill.qty, sizeUSD,
    stopLoss, takeProfit, orderId: fill.orderId, openedAt: base.timestamp, paper: fill.paper,
  });
  writeCsvRow({
    timestamp: base.timestamp, symbol, action: "OPEN", side: entry.direction.toUpperCase(),
    quantity: fill.qty, price: fill.price, totalUSD: sizeUSD, fee: fill.fee,
    orderId: fill.orderId, mode: config.paperTrading ? "PAPER" : "LIVE", notes: "all conditions met",
  });
  line(`  ${symbol}: 🟢 OPENED ${entry.direction} $${sizeUSD.toFixed(2)} @ ${fill.price.toFixed(2)} | stop ${stopLoss.toFixed(2)} tp ${takeProfit.toFixed(2)}`);
  await notify(config.notifyWebhook, { type: "entry", symbol, side: entry.direction, sizeUSD, price: fill.price, mode: fill.paper ? "PAPER" : "LIVE" });
  return { ...base, action: "entry", direction: entry.direction, sizeUSD, stopLoss, takeProfit };
}

// ── Main run ─────────────────────────────────────────────────────────────────
async function run() {
  const started = Date.now();
  checkOnboarding();
  const config = loadConfig();
  initCsv();

  rule();
  line("  Claude Trading Bot");
  line(`  ${new Date().toISOString()}`);
  line(`  Mode: ${config.paperTrading ? "📋 PAPER TRADING" : "🔴 LIVE TRADING"} | ${config.tradeMode}`);
  line(`  Strategy: ${config.rules.strategy.name}`);
  line(`  Watchlist: ${config.watchlist.join(", ")} @ ${config.timeframe}`);
  for (const w of config.warnings) line(`  ⚠️  ${w}`);
  rule();

  const lock = acquireLock();
  if (!lock.acquired) {
    line(`\n⏭️  Another run holds the lock (pid ${lock.heldBy.pid}) — skipping this fire.`);
    writeHealth({ lastRunAt: new Date().toISOString(), status: "skipped", reason: "locked" });
    return 0;
  }

  const state = loadState();
  const actions = [];
  const failures = [];

  try {
    // Fan out: fetch every symbol's candles in parallel; a failure is reported,
    // never silently dropped (guards against "silent node failure").
    line("\n── Fetching market data (parallel) ─────────────────────");
    const fetched = await Promise.allSettled(
      config.watchlist.map((s) => fetchCandles(s, config.timeframe, 500).then((c) => ({ symbol: s, candles: c }))),
    );

    // Fan in: execute sequentially so the shared daily budget and state stay consistent.
    line("\n── Evaluating symbols ──────────────────────────────────");
    for (let i = 0; i < fetched.length; i++) {
      const symbol = config.watchlist[i];
      const r = fetched[i];
      if (r.status === "rejected") {
        line(`  ${symbol}: ⚠️ data fetch failed — ${r.reason.message}`);
        failures.push({ symbol, error: r.reason.message });
        continue;
      }
      const rec = await processSymbol(symbol, r.value.candles, config, state);
      actions.push(rec);
    }

    saveState(state);
    const runRecord = {
      timestamp: new Date().toISOString(),
      paperTrading: config.paperTrading,
      watchlist: config.watchlist,
      timeframe: config.timeframe,
      actions,
      failures,
    };
    appendDecisionLog(runRecord);

    const durationMs = Date.now() - started;
    const status = failures.length && failures.length === config.watchlist.length ? "error" : "ok";
    writeHealth({
      lastRunAt: runRecord.timestamp,
      status,
      durationMs,
      symbolsProcessed: actions.length,
      openPositions: Object.keys(state.open).length,
      actions: actions.map((a) => ({ symbol: a.symbol, action: a.action })),
      failures,
    });

    rule();
    line(`  Done in ${durationMs}ms — ${actions.length} evaluated, ${failures.length} failed, ${Object.keys(state.open).length} open`);
    rule();

    // Non-zero only when the whole run failed, so Railway's ON_FAILURE restart is meaningful.
    return status === "error" ? 1 : 0;
  } catch (err) {
    writeHealth({ lastRunAt: new Date().toISOString(), status: "error", error: err.message });
    await notify(config.notifyWebhook, { type: "error", message: err.message });
    throw err;
  } finally {
    releaseLock();
  }
}

// ── Tax / PnL summary ────────────────────────────────────────────────────────
function taxSummary() {
  if (!existsSync(CSV_FILE)) return line("No trades.csv yet — no trades recorded.");
  const rows = readFileSync(CSV_FILE, "utf8").trim().split("\n").slice(1)
    .map((l) => l.split(",")).filter((r) => r[4] && ["OPEN", "CLOSE", "BLOCKED"].includes(r[4]));
  const closes = rows.filter((r) => r[4] === "CLOSE");
  const opens = rows.filter((r) => r[4] === "OPEN");
  const realized = closes.reduce((s, r) => s + (parseFloat(r[10]) || 0), 0);
  const fees = rows.reduce((s, r) => s + (parseFloat(r[9]) || 0), 0);
  const wins = closes.filter((r) => (parseFloat(r[10]) || 0) > 0).length;

  line("\n── Tax / PnL Summary ───────────────────────────────────\n");
  line(`  Positions opened  : ${opens.length}`);
  line(`  Positions closed  : ${closes.length}`);
  line(`  Winning closes    : ${wins}${closes.length ? ` (${((wins / closes.length) * 100).toFixed(1)}%)` : ""}`);
  line(`  Realized PnL      : $${realized.toFixed(2)}`);
  line(`  Total fees (est.) : $${fees.toFixed(4)}`);
  line(`\n  Full record: ${CSV_FILE}\n`);
}

// ── Backtest ─────────────────────────────────────────────────────────────────
async function backtest() {
  const config = loadConfig();
  const symbol = process.env.SYMBOL || config.watchlist[0];
  const tf = process.env.TIMEFRAME || config.timeframe;
  line(`\nBacktesting ${symbol} @ ${tf} (${config.rules.strategy.name})...\n`);
  const candles = await fetchCandles(symbol, tf, 1000);
  const r = runBacktest(candles, config.rules, { tradeMode: config.tradeMode });
  line(`  Candles          : ${candles.length}`);
  line(`  Trades           : ${r.trades}`);
  line(`  Win rate         : ${r.winRate.toFixed(1)}% (${r.wins}W / ${r.losses}L)`);
  line(`  Total PnL        : $${r.totalPnl.toFixed(2)} (per $100 position)`);
  line(`  Max drawdown     : $${r.maxDrawdown.toFixed(2)}`);
  line(`  Avg win / loss   : $${r.avgWin.toFixed(2)} / $${r.avgLoss.toFixed(2)}`);
  line("\n  Note: illustrative, single-position, no fees/slippage modeled.\n");
}

// ── Entry point (only when run directly, not when imported by tests) ─────────
if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2);
  if (argv.includes("--tax-summary")) {
    taxSummary();
  } else if (argv.includes("--backtest")) {
    backtest().catch((e) => { console.error("Backtest error:", e.message); process.exit(1); });
  } else if (argv.includes("--check")) {
    process.exit(runChecks() ? 0 : 1);
  } else {
    run().then((code) => process.exit(code)).catch((err) => { console.error("Bot error:", err); process.exit(1); });
  }
}

export { run, processSymbol as _processSymbol };
