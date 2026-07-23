/**
 * Positions — durable open-position state and closed-trade history.
 *
 * The original bot had no concept of an open position, so it could only ever
 * buy and never close. This is the state that makes the exit loop possible.
 * Stored in positions.json (gitignored). Paper and live positions live here
 * side by side, tagged by `paper`.
 */

import { readFileSync, writeFileSync, existsSync } from "fs";

const FILE = "positions.json";

export function loadState(path = FILE) {
  if (!existsSync(path)) return { open: {}, closed: [] };
  try {
    const s = JSON.parse(readFileSync(path, "utf8"));
    return { open: s.open || {}, closed: s.closed || [] };
  } catch {
    return { open: {}, closed: [] };
  }
}

export function saveState(state, path = FILE) {
  writeFileSync(path, JSON.stringify(state, null, 2));
}

export function getOpen(state, symbol) {
  return state.open[symbol] || null;
}

export function openPosition(state, position) {
  state.open[position.symbol] = position;
  return state;
}

// Move a symbol from open to closed history, recording realized PnL.
export function closePosition(state, symbol, { exitPrice, pnl, reason, timestamp, orderId }) {
  const pos = state.open[symbol];
  if (!pos) return state;
  delete state.open[symbol];
  state.closed.push({
    symbol,
    side: pos.side,
    entryPrice: pos.entryPrice,
    exitPrice,
    qty: pos.qty,
    sizeUSD: pos.sizeUSD,
    pnl,
    reason,
    openedAt: pos.openedAt,
    closedAt: timestamp,
    exitOrderId: orderId,
    paper: pos.paper,
  });
  return state;
}

export function openSymbols(state) {
  return Object.keys(state.open);
}
