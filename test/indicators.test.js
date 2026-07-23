import { test } from "node:test";
import assert from "node:assert/strict";
import { ema, emaSeries, rsi, vwap, macd, atr } from "../src/indicators.js";

function candle(time, o, h, l, c, v) {
  return { time, open: o, high: h, low: l, close: c, volume: v };
}

test("ema of a flat series equals the constant", () => {
  assert.equal(ema([5, 5, 5, 5, 5], 3), 5);
});

test("ema returns null when not enough data", () => {
  assert.equal(ema([1, 2], 5), null);
});

test("ema trends toward the latest values", () => {
  const rising = ema([1, 2, 3, 4, 5, 6, 7, 8], 3);
  assert.ok(rising > 5 && rising < 8, `expected between 5 and 8, got ${rising}`);
});

test("emaSeries is null-padded until the period is reached", () => {
  const s = emaSeries([1, 2, 3, 4], 3);
  assert.equal(s[0], null);
  assert.equal(s[1], null);
  assert.equal(s[2], 2); // SMA seed of first 3 = 2
  assert.ok(s[3] > 2);
});

test("rsi is 100 when every change is a gain", () => {
  assert.equal(rsi([1, 2, 3, 4, 5], 4), 100);
});

test("rsi is 50 when the price never moves", () => {
  assert.equal(rsi([5, 5, 5, 5, 5], 4), 50);
});

test("rsi is between 0 and 100 for mixed moves", () => {
  const r = rsi([1, 2, 1.5, 2.5, 2, 3], 3);
  assert.ok(r > 0 && r < 100);
});

test("vwap weights by volume within the UTC session", () => {
  const base = Date.UTC(2026, 0, 2, 1, 0, 0); // 01:00 UTC, same session as now
  const now = Date.UTC(2026, 0, 2, 5, 0, 0);
  const candles = [
    candle(base, 100, 100, 100, 100, 10),
    candle(base + 3600000, 200, 200, 200, 200, 30),
  ];
  // typical prices 100 and 200, volumes 10 and 30 -> (100*10 + 200*30)/40 = 175
  assert.equal(vwap(candles, now), 175);
});

test("vwap ignores candles from a previous session", () => {
  const now = Date.UTC(2026, 0, 2, 5, 0, 0);
  const yesterday = Date.UTC(2026, 0, 1, 5, 0, 0);
  const candles = [candle(yesterday, 1, 1, 1, 1, 100)];
  assert.equal(vwap(candles, now), null);
});

test("macd histogram is macd minus signal", () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 3) * 5);
  const m = macd(closes);
  assert.ok(m !== null);
  assert.ok(Math.abs(m.histogram - (m.macd - m.signal)) < 1e-9);
});

test("atr is positive for a moving market", () => {
  const candles = Array.from({ length: 20 }, (_, i) =>
    candle(i, 100 + i, 102 + i, 98 + i, 100 + i, 1),
  );
  const a = atr(candles, 14);
  assert.ok(a > 0);
});
