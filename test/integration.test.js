import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { processSymbol } from "../bot.js";
import { DEFAULT_SIGNALS, DEFAULT_RISK } from "../src/config.js";

// Candles engineered to satisfy the long-entry conditions:
// price above a rising EMA and above VWAP(=100), a 3-bar RSI dip, within 1.5%.
// high=low=(300-c)/2 forces every candle's typical price to 100, pinning VWAP.
function entryCandles(base) {
  const closes = [96, 97, 98, 99, 100, 101, 102, 101.7, 101.5, 101.3];
  return closes.map((c, i) => ({
    time: base + i * 30 * 60000,
    open: c, high: (300 - c) / 2, low: (300 - c) / 2, close: c, volume: 1,
  }));
}

function paperConfig() {
  return {
    watchlist: ["BTCUSDT"],
    timeframe: "4H",
    portfolioValue: 1000,
    maxTradeSizeUSD: 100,
    maxTradesPerDay: 3,
    paperTrading: true,
    tradeMode: "spot",
    notifyWebhook: null,
    bitget: {},
    rules: {
      strategy: { name: "test" },
      signals: { ...DEFAULT_SIGNALS },
      risk: JSON.parse(JSON.stringify(DEFAULT_RISK)),
    },
  };
}

test("full loop: opens a long, then closes it at take-profit with positive PnL", async () => {
  // Isolate file writes (trades.csv) in a temp cwd.
  const cwd = process.cwd();
  process.chdir(mkdtempSync(join(tmpdir(), "bot-it-")));
  try {
    const base = Date.UTC(2026, 0, 15, 0, 0, 0);
    const now = base + 5 * 3600000;
    const config = paperConfig();
    const state = { open: {}, closed: [] };

    // 1) Entry
    const open = await processSymbol("BTCUSDT", entryCandles(base), config, state, now);
    assert.equal(open.action, "entry", `expected entry, got ${open.action}`);
    assert.equal(open.direction, "long");
    assert.ok(state.open.BTCUSDT, "position should be recorded");
    const pos = state.open.BTCUSDT;
    assert.ok(pos.stopLoss < pos.entryPrice && pos.takeProfit > pos.entryPrice);

    // 2) Drive price above take-profit and re-run — should close.
    const exitBars = entryCandles(base);
    exitBars.push({ time: base + 10 * 30 * 60000, open: 102.5, high: 100, low: 100, close: 102.5, volume: 1 });
    const close = await processSymbol("BTCUSDT", exitBars, config, state, now);
    assert.equal(close.action, "exit", `expected exit, got ${close.action}`);
    assert.match(close.reason, /take-profit/);
    assert.ok(close.pnl > 0, `expected positive PnL, got ${close.pnl}`);
    assert.equal(state.open.BTCUSDT, undefined, "position should be cleared");
    assert.equal(state.closed.length, 1);

    // 3) Ledger reflects both fills.
    assert.ok(existsSync("trades.csv"));
    const csv = readFileSync("trades.csv", "utf8");
    assert.match(csv, /OPEN,LONG/);
    assert.match(csv, /CLOSE,LONG/);
  } finally {
    process.chdir(cwd);
  }
});

test("spot short signal is skipped, never bought", async () => {
  const cwd = process.cwd();
  process.chdir(mkdtempSync(join(tmpdir(), "bot-it-")));
  try {
    const base = Date.UTC(2026, 0, 15, 0, 0, 0);
    const now = base + 5 * 3600000;
    // Mirror image: price below VWAP/EMA, RSI spiking up -> short setup.
    const closes = [104, 103, 102, 101, 100, 99, 98, 98.3, 98.5, 98.7];
    const candles = closes.map((c, i) => ({
      time: base + i * 30 * 60000, open: c, high: (300 - c) / 2, low: (300 - c) / 2, close: c, volume: 1,
    }));
    const config = paperConfig(); // spot
    const state = { open: {}, closed: [] };
    const r = await processSymbol("BTCUSDT", candles, config, state, now);
    assert.equal(r.action, "skip-direction", `expected skip-direction, got ${r.action}`);
    assert.equal(state.open.BTCUSDT, undefined, "must not open anything on spot short");
  } finally {
    process.chdir(cwd);
  }
});
