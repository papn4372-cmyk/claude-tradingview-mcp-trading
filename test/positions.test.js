import { test } from "node:test";
import assert from "node:assert/strict";
import { openPosition, closePosition, getOpen, openSymbols } from "../src/positions.js";

test("open then close moves a position into closed history with its PnL", () => {
  let state = { open: {}, closed: [] };
  state = openPosition(state, {
    symbol: "BTCUSDT", side: "long", entryPrice: 100, qty: 1, sizeUSD: 100,
    stopLoss: 99, takeProfit: 102, openedAt: "2026-07-23T00:00:00.000Z", paper: true,
  });
  assert.ok(getOpen(state, "BTCUSDT"));
  assert.deepEqual(openSymbols(state), ["BTCUSDT"]);

  state = closePosition(state, "BTCUSDT", {
    exitPrice: 102, pnl: 2, reason: "take-profit hit", timestamp: "2026-07-23T01:00:00.000Z", orderId: "X1",
  });
  assert.equal(getOpen(state, "BTCUSDT"), null);
  assert.equal(state.closed.length, 1);
  assert.equal(state.closed[0].pnl, 2);
  assert.equal(state.closed[0].exitPrice, 102);
  assert.equal(state.closed[0].side, "long");
});

test("closing an unknown symbol is a no-op, not a crash", () => {
  const state = { open: {}, closed: [] };
  const after = closePosition(state, "NOPE", { exitPrice: 1, pnl: 0, reason: "", timestamp: "t" });
  assert.equal(after.closed.length, 0);
});
