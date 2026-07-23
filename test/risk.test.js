import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canOpen,
  positionSizeUSD,
  directionAllowed,
  consecutiveLosses,
  realizedPnlToday,
  tradesOpenedToday,
} from "../src/risk.js";
import { DEFAULT_RISK } from "../src/config.js";

function makeConfig(over = {}) {
  return {
    portfolioValue: 1000,
    maxTradeSizeUSD: 100,
    maxTradesPerDay: 3,
    tradeMode: "spot",
    rules: { risk: JSON.parse(JSON.stringify(DEFAULT_RISK)) },
    ...over,
  };
}

const today = () => new Date().toISOString().slice(0, 10);

test("canOpen allows a fresh symbol under all caps", () => {
  const r = canOpen({ state: { open: {}, closed: [] }, config: makeConfig(), symbol: "BTCUSDT" });
  assert.equal(r.allowed, true);
});

test("canOpen blocks a second position on the same symbol", () => {
  const state = { open: { BTCUSDT: { openedAt: Date.now() } }, closed: [] };
  const r = canOpen({ state, config: makeConfig(), symbol: "BTCUSDT" });
  assert.equal(r.allowed, false);
  assert.match(r.reason, /already in an open position/);
});

test("canOpen enforces the daily trade cap", () => {
  const now = Date.now();
  const closed = [1, 2, 3].map(() => ({ openedAt: now, closedAt: now, pnl: 1 }));
  const r = canOpen({ state: { open: {}, closed }, config: makeConfig({ maxTradesPerDay: 3 }), symbol: "ETHUSDT" });
  assert.equal(r.allowed, false);
  assert.match(r.reason, /daily trade cap/);
});

test("circuit breaker halts on daily loss limit", () => {
  const now = Date.now();
  // 3% of 1000 = 30 loss limit; one -40 loss trips it
  const closed = [{ openedAt: now, closedAt: now, pnl: -40 }];
  const r = canOpen({ state: { open: {}, closed }, config: makeConfig(), symbol: "ETHUSDT" });
  assert.equal(r.allowed, false);
  assert.match(r.reason, /circuit breaker/);
  assert.match(r.reason, /realized PnL/);
});

test("circuit breaker halts on consecutive losses", () => {
  const now = Date.now();
  // aged to prior days so the daily cap doesn't fire first — the breaker is under test
  const old = now - 5 * 24 * 3600 * 1000;
  const closed = [-1, -1, -1, -1].map((pnl) => ({ openedAt: old, closedAt: old, pnl }));
  const r = canOpen({ state: { open: {}, closed }, config: makeConfig(), symbol: "ETHUSDT" });
  assert.equal(r.allowed, false);
  assert.match(r.reason, /consecutive losses/);
});

test("consecutiveLosses counts back only until a win", () => {
  const closed = [{ pnl: -1 }, { pnl: 5 }, { pnl: -1 }, { pnl: -1 }];
  assert.equal(consecutiveLosses({ closed }), 2);
});

test("positionSizeUSD respects the smaller of risk% and hard cap", () => {
  assert.equal(positionSizeUSD(makeConfig({ portfolioValue: 1000, maxTradeSizeUSD: 100 })), 10);
  assert.equal(positionSizeUSD(makeConfig({ portfolioValue: 100000, maxTradeSizeUSD: 100 })), 100);
});

test("spot cannot short", () => {
  assert.equal(directionAllowed("short", "spot").allowed, false);
  assert.equal(directionAllowed("short", "futures").allowed, true);
  assert.equal(directionAllowed("long", "spot").allowed, true);
});

test("realizedPnlToday sums only today's closed trades", () => {
  const now = Date.now();
  const state = {
    open: {},
    closed: [
      { closedAt: now, pnl: 5 },
      { closedAt: now, pnl: -2 },
      { closedAt: Date.parse("2020-01-01"), pnl: 100 },
    ],
  };
  assert.equal(realizedPnlToday(state, now), 3);
});

test("tradesOpenedToday counts open and closed opened today", () => {
  const now = Date.now();
  const state = {
    open: { BTCUSDT: { openedAt: now } },
    closed: [{ openedAt: now, closedAt: now }],
  };
  assert.equal(tradesOpenedToday(state, now), 2);
});
