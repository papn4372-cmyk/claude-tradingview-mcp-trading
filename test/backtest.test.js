import { test } from "node:test";
import assert from "node:assert/strict";
import { runBacktest } from "../src/backtest.js";
import { DEFAULT_SIGNALS, DEFAULT_RISK } from "../src/config.js";

const rules = { signals: { ...DEFAULT_SIGNALS }, risk: JSON.parse(JSON.stringify(DEFAULT_RISK)) };

function synth(n) {
  const base = Date.UTC(2026, 0, 15, 0, 0, 0);
  return Array.from({ length: n }, (_, i) => {
    const c = 100 + Math.sin(i / 5) * 1.2; // gentle oscillation, stays near VWAP
    return { time: base + i * 60000, open: c, high: (300 - c) / 2, low: (300 - c) / 2, close: c, volume: 1 };
  });
}

test("backtest runs the full loop over many bars without throwing", () => {
  const r = runBacktest(synth(600), rules, { tradeMode: "spot" });
  assert.equal(typeof r.trades, "number");
  assert.equal(typeof r.totalPnl, "number");
  assert.ok(r.winRate >= 0 && r.winRate <= 100);
  assert.ok(Array.isArray(r.detail));
});

test("backtest on too-little data yields zero trades, not an error", () => {
  const r = runBacktest(synth(10), rules, { tradeMode: "spot" });
  assert.equal(r.trades, 0);
});

test("every backtested trade carries an entry, exit, and reason", () => {
  const r = runBacktest(synth(600), rules, { tradeMode: "spot" });
  for (const t of r.detail) {
    assert.ok(t.entryPrice > 0 && t.exitPrice > 0);
    assert.ok(typeof t.reason === "string" && t.reason.length > 0);
    assert.ok(t.side === "long" || t.side === "short");
  }
});
