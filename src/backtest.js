/**
 * Backtest — walks historical candles bar by bar, running the exact same
 * strategy and exit logic the live bot uses, and reports the result. The README
 * has always told users to "run the backtest"; this is that backtest.
 *
 * It is deliberately single-position and long/short aware, mirroring the live
 * control loop: open on an entry signal, then manage the position to its exit
 * before considering the next entry.
 */

import { computeSnapshot, evaluateEntry, evaluateExit, bracketFor, realizedPnl } from "./strategy.js";

export function runBacktest(candles, rules, { tradeMode = "spot", warmup = 50 } = {}) {
  const { signals, risk } = rules;
  const trades = [];
  let open = null;
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;

  for (let i = warmup; i < candles.length; i++) {
    const window = candles.slice(0, i + 1);
    const now = window[window.length - 1].time;
    const snap = computeSnapshot(window, signals, now);
    if (snap.price == null) continue;

    if (open) {
      const { exit, reason } = evaluateExit(open, snap, signals);
      if (exit) {
        const pnl = realizedPnl(open.side, open.entryPrice, snap.price, open.qty);
        equity += pnl;
        peak = Math.max(peak, equity);
        maxDrawdown = Math.min(maxDrawdown, equity - peak);
        trades.push({ ...open, exitPrice: snap.price, pnl, reason, closedAt: now });
        open = null;
      }
      continue; // one position at a time
    }

    const entry = evaluateEntry(snap, signals);
    if (entry.direction) {
      if (entry.direction === "short" && tradeMode === "spot") continue; // can't short spot
      const sizeUSD = 100;
      const qty = sizeUSD / snap.price;
      const { stopLoss, takeProfit } = bracketFor(entry.direction, snap.price, risk);
      open = {
        side: entry.direction,
        entryPrice: snap.price,
        qty,
        sizeUSD,
        stopLoss,
        takeProfit,
        openedAt: now,
      };
    }
  }

  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    totalPnl: equity,
    maxDrawdown,
    avgWin: wins.length ? wins.reduce((s, t) => s + t.pnl, 0) / wins.length : 0,
    avgLoss: losses.length ? losses.reduce((s, t) => s + t.pnl, 0) / losses.length : 0,
    detail: trades,
  };
}
