/**
 * Strategy — turns indicator values into a decision, parameterised entirely by
 * rules.json `signals`. Change a threshold in rules.json and the safety check
 * changes with it. That is what makes the README's promise true.
 *
 * evaluateEntry() answers "should we open, and in which direction?"
 * evaluateExit()  answers "given an open position, should we close?"
 */

import { ema, rsi, vwap } from "./indicators.js";

// Compute the indicator snapshot the strategy needs from raw candles.
export function computeSnapshot(candles, signals, now = Date.now()) {
  const closes = candles.map((c) => c.close);
  const price = closes[closes.length - 1];
  return {
    price,
    ema: ema(closes, signals.ema_period),
    vwap: vwap(candles, now),
    rsi: rsi(closes, signals.rsi_period),
  };
}

function condition(label, required, actual, pass) {
  return { label, required, actual, pass };
}

/**
 * Decide whether to enter and in which direction.
 * Returns { direction: "long"|"short"|null, allPass, bias, conditions }.
 * direction is non-null only when every entry condition for that side passes.
 */
export function evaluateEntry(snap, signals) {
  const { price, ema: emaVal, vwap: vwapVal, rsi: rsiVal } = snap;
  if (emaVal == null || vwapVal == null || rsiVal == null) {
    return {
      direction: null,
      allPass: false,
      bias: "unknown",
      conditions: [condition("Indicators available", "all present", "missing data", false)],
    };
  }

  const bullish = price > vwapVal && price > emaVal;
  const bearish = price < vwapVal && price < emaVal;
  const distPct = Math.abs((price - vwapVal) / vwapVal) * 100;

  if (bullish) {
    const conditions = [
      condition("Price above VWAP (buyers in control)", `> ${vwapVal.toFixed(2)}`, price.toFixed(2), price > vwapVal),
      condition("Price above EMA (uptrend confirmed)", `> ${emaVal.toFixed(2)}`, price.toFixed(2), price > emaVal),
      condition(
        `RSI(${signals.rsi_period}) below ${signals.rsi_long_threshold} (pullback in uptrend)`,
        `< ${signals.rsi_long_threshold}`,
        rsiVal.toFixed(2),
        rsiVal < signals.rsi_long_threshold,
      ),
      condition(
        `Within ${signals.max_dist_from_vwap_pct}% of VWAP (not overextended)`,
        `< ${signals.max_dist_from_vwap_pct}%`,
        `${distPct.toFixed(2)}%`,
        distPct < signals.max_dist_from_vwap_pct,
      ),
    ];
    const allPass = conditions.every((c) => c.pass);
    return { direction: allPass ? "long" : null, allPass, bias: "bullish", conditions };
  }

  if (bearish) {
    const conditions = [
      condition("Price below VWAP (sellers in control)", `< ${vwapVal.toFixed(2)}`, price.toFixed(2), price < vwapVal),
      condition("Price below EMA (downtrend confirmed)", `< ${emaVal.toFixed(2)}`, price.toFixed(2), price < emaVal),
      condition(
        `RSI(${signals.rsi_period}) above ${signals.rsi_short_threshold} (bounce in downtrend)`,
        `> ${signals.rsi_short_threshold}`,
        rsiVal.toFixed(2),
        rsiVal > signals.rsi_short_threshold,
      ),
      condition(
        `Within ${signals.max_dist_from_vwap_pct}% of VWAP (not overextended)`,
        `< ${signals.max_dist_from_vwap_pct}%`,
        `${distPct.toFixed(2)}%`,
        distPct < signals.max_dist_from_vwap_pct,
      ),
    ];
    const allPass = conditions.every((c) => c.pass);
    return { direction: allPass ? "short" : null, allPass, bias: "bearish", conditions };
  }

  return {
    direction: null,
    allPass: false,
    bias: "neutral",
    conditions: [condition("Market bias", "bullish or bearish", "neutral", false)],
  };
}

// Derive the protective stop and target for a fresh entry from risk params.
export function bracketFor(direction, entryPrice, risk) {
  const stopFrac = risk.stop_loss_pct / 100;
  const tpFrac = (risk.take_profit_pct ?? risk.stop_loss_pct * 2) / 100;
  if (direction === "long") {
    return { stopLoss: entryPrice * (1 - stopFrac), takeProfit: entryPrice * (1 + tpFrac) };
  }
  return { stopLoss: entryPrice * (1 + stopFrac), takeProfit: entryPrice * (1 - tpFrac) };
}

/**
 * Given an open position and the current snapshot, decide whether to exit.
 * Exit triggers, in priority order: stop-loss, take-profit, RSI mean-reversion.
 * Returns { exit: bool, reason: string|null }.
 */
export function evaluateExit(position, snap, signals) {
  const { price, rsi: rsiVal } = snap;
  if (position.side === "long") {
    if (price <= position.stopLoss) return { exit: true, reason: "stop-loss hit" };
    if (price >= position.takeProfit) return { exit: true, reason: "take-profit hit" };
    if (rsiVal != null && rsiVal >= signals.rsi_exit_level)
      return { exit: true, reason: `RSI crossed back above ${signals.rsi_exit_level}` };
  } else if (position.side === "short") {
    if (price >= position.stopLoss) return { exit: true, reason: "stop-loss hit" };
    if (price <= position.takeProfit) return { exit: true, reason: "take-profit hit" };
    if (rsiVal != null && rsiVal <= signals.rsi_exit_level)
      return { exit: true, reason: `RSI crossed back below ${signals.rsi_exit_level}` };
  }
  return { exit: false, reason: null };
}

// Realized PnL in USD for closing `qty` units opened at `entryPrice`.
export function realizedPnl(side, entryPrice, exitPrice, qty) {
  const dir = side === "long" ? 1 : -1;
  return (exitPrice - entryPrice) * qty * dir;
}
