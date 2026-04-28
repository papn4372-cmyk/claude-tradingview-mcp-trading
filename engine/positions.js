/**
 * Position manager — tracks open positions and evaluates exit conditions.
 *
 * Positions are persisted to positions.json so they survive bot restarts.
 * Each position records entry price, size, and the exit targets that apply.
 */

import { readFileSync, writeFileSync } from "fs";
import { evalCondition } from "./evaluator.js";

const POSITIONS_FILE = "positions.json";

// ─── Persistence ─────────────────────────────────────────────────────────────

export function loadPositions() {
  try {
    return JSON.parse(readFileSync(POSITIONS_FILE, "utf8"));
  } catch {
    return [];
  }
}

export function savePositions(positions) {
  writeFileSync(POSITIONS_FILE, JSON.stringify(positions, null, 2));
}

// ─── Queries ─────────────────────────────────────────────────────────────────

export function getOpenPosition(positions, symbol) {
  return positions.find((p) => p.symbol === symbol && p.open) ?? null;
}

export function countOpenPositions(positions) {
  return positions.filter((p) => p.open).length;
}

// ─── Exit evaluation ──────────────────────────────────────────────────────────

/**
 * Check whether an open position should be closed given the current price and indicators.
 * Checks in order: stop-loss → take-profit → signal exit.
 * Returns { shouldClose: bool, reason: string | null }
 */
export function checkExits(position, price, ctx, exitDef) {
  const { side, entryPrice } = position;
  const isLong = side === "buy";

  // Stop loss
  if (exitDef.stop_loss) {
    const sl = exitDef.stop_loss;

    if (sl.type === "pct") {
      const trigger = isLong
        ? entryPrice * (1 - sl.value / 100)
        : entryPrice * (1 + sl.value / 100);
      if (isLong ? price <= trigger : price >= trigger)
        return { shouldClose: true, reason: `Stop loss — ${sl.value}% | trigger $${trigger.toFixed(2)}` };
    }

    if (sl.type === "atr") {
      const atrKey = sl.indicator ?? "atr14";
      const atrVal = ctx[atrKey];
      if (atrVal != null) {
        const trigger = isLong
          ? entryPrice - sl.multiplier * atrVal
          : entryPrice + sl.multiplier * atrVal;
        if (isLong ? price <= trigger : price >= trigger)
          return { shouldClose: true, reason: `ATR stop — ${sl.multiplier}× ${atrKey} | trigger $${trigger.toFixed(2)}` };
      }
    }

    // Trailing stop: tracks the highest (long) or lowest (short) since entry
    if (sl.type === "trailing_pct") {
      const peak = position.peak ?? entryPrice;
      const newPeak = isLong ? Math.max(peak, price) : Math.min(peak, price);
      position.peak = newPeak; // mutate in place — caller must savePositions()
      const trigger = isLong
        ? newPeak * (1 - sl.value / 100)
        : newPeak * (1 + sl.value / 100);
      if (isLong ? price <= trigger : price >= trigger)
        return { shouldClose: true, reason: `Trailing stop — ${sl.value}% from peak $${newPeak.toFixed(2)}` };
    }
  }

  // Take profit
  if (exitDef.take_profit) {
    const tp = exitDef.take_profit;

    if (tp.type === "pct") {
      const trigger = isLong
        ? entryPrice * (1 + tp.value / 100)
        : entryPrice * (1 - tp.value / 100);
      if (isLong ? price >= trigger : price <= trigger)
        return { shouldClose: true, reason: `Take profit — ${tp.value}% | trigger $${trigger.toFixed(2)}` };
    }

    if (tp.type === "indicator_touch") {
      const indVal = ctx[tp.indicator];
      if (indVal != null) {
        const hit = isLong ? price >= indVal : price <= indVal;
        if (hit)
          return { shouldClose: true, reason: `Take profit — ${tp.indicator} touch at $${indVal.toFixed(2)}` };
      }
    }

    if (tp.type === "atr") {
      const atrKey = tp.indicator ?? "atr14";
      const atrVal = ctx[atrKey];
      if (atrVal != null) {
        const trigger = isLong
          ? entryPrice + tp.multiplier * atrVal
          : entryPrice - tp.multiplier * atrVal;
        if (isLong ? price >= trigger : price <= trigger)
          return { shouldClose: true, reason: `ATR take profit — ${tp.multiplier}× ${atrKey} | trigger $${trigger.toFixed(2)}` };
      }
    }
  }

  // Signal-based exit
  if (exitDef.signal) {
    const sigDef = isLong ? exitDef.signal.long : exitDef.signal.short;
    if (sigDef && evalCondition(sigDef, ctx))
      return { shouldClose: true, reason: "Exit signal triggered" };
  }

  return { shouldClose: false, reason: null };
}

// ─── Mutations ────────────────────────────────────────────────────────────────

export function addPosition(positions, { symbol, side, entryPrice, size, orderId, timestamp }) {
  positions.push({ symbol, side, entryPrice, size, orderId, timestamp, open: true });
}

export function closePositionRecord(positions, symbol) {
  const pos = positions.find((p) => p.symbol === symbol && p.open);
  if (pos) pos.open = false;
  return pos ?? null;
}
