import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateEntry,
  evaluateExit,
  bracketFor,
  realizedPnl,
} from "../src/strategy.js";
import { DEFAULT_SIGNALS } from "../src/config.js";

const S = DEFAULT_SIGNALS;

test("long entry fires when price is above VWAP+EMA and RSI is oversold and near VWAP", () => {
  const snap = { price: 100.5, ema: 100, vwap: 100, rsi: 20 };
  const r = evaluateEntry(snap, S);
  assert.equal(r.bias, "bullish");
  assert.equal(r.direction, "long");
  assert.equal(r.allPass, true);
});

test("short entry produces direction 'short', never a buy", () => {
  const snap = { price: 99.5, ema: 100, vwap: 100, rsi: 80 };
  const r = evaluateEntry(snap, S);
  assert.equal(r.bias, "bearish");
  assert.equal(r.direction, "short"); // regression guard: bearish must NOT be long
  assert.equal(r.allPass, true);
});

test("no entry when overextended from VWAP even if other conditions pass", () => {
  const snap = { price: 105, ema: 100, vwap: 100, rsi: 20 }; // 5% away > 1.5%
  const r = evaluateEntry(snap, S);
  assert.equal(r.direction, null);
  assert.equal(r.allPass, false);
});

test("neutral bias yields no trade", () => {
  const snap = { price: 100, ema: 100, vwap: 100, rsi: 50 };
  const r = evaluateEntry(snap, S);
  assert.equal(r.bias, "neutral");
  assert.equal(r.direction, null);
});

test("missing indicators are handled, not crashed", () => {
  const r = evaluateEntry({ price: 100, ema: null, vwap: 100, rsi: 20 }, S);
  assert.equal(r.direction, null);
  assert.equal(r.allPass, false);
});

test("thresholds come from rules.json: a laxer RSI threshold changes the outcome", () => {
  const snap = { price: 100.5, ema: 100, vwap: 100, rsi: 45 };
  assert.equal(evaluateEntry(snap, S).direction, null); // 45 not < 30
  const lax = { ...S, rsi_long_threshold: 50 };
  assert.equal(evaluateEntry(snap, lax).direction, "long"); // 45 < 50
});

test("bracketFor places stop below and target above for longs", () => {
  const { stopLoss, takeProfit } = bracketFor("long", 100, { stop_loss_pct: 1, take_profit_pct: 2 });
  assert.equal(stopLoss, 99);
  assert.equal(takeProfit, 102);
});

test("bracketFor inverts for shorts", () => {
  const { stopLoss, takeProfit } = bracketFor("short", 100, { stop_loss_pct: 1, take_profit_pct: 2 });
  assert.equal(stopLoss, 101);
  assert.equal(takeProfit, 98);
});

test("long exits on stop-loss", () => {
  const pos = { side: "long", stopLoss: 99, takeProfit: 102 };
  assert.deepEqual(evaluateExit(pos, { price: 98, rsi: 40 }, S).exit, true);
});

test("long exits on RSI mean-reversion", () => {
  const pos = { side: "long", stopLoss: 90, takeProfit: 200 };
  const r = evaluateExit(pos, { price: 100, rsi: 55 }, S);
  assert.equal(r.exit, true);
  assert.match(r.reason, /RSI/);
});

test("short exits when price rises to stop", () => {
  const pos = { side: "short", stopLoss: 101, takeProfit: 98 };
  assert.equal(evaluateExit(pos, { price: 102, rsi: 60 }, S).exit, true);
});

test("no exit while position is comfortably in range", () => {
  const pos = { side: "long", stopLoss: 90, takeProfit: 200 };
  assert.equal(evaluateExit(pos, { price: 100, rsi: 20 }, S).exit, false);
});

test("realizedPnl is directionally correct", () => {
  assert.equal(realizedPnl("long", 100, 110, 2), 20);
  assert.equal(realizedPnl("short", 100, 90, 2), 20);
  assert.equal(realizedPnl("long", 100, 90, 2), -20);
});
