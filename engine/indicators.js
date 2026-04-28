/**
 * Indicator library — every function takes (candles, ...params) for a uniform interface.
 * Returns the current-bar value (scalar or object for compound indicators like MACD).
 * Returns null when there isn't enough history.
 *
 * To add a new indicator: export a function here, then reference it by name in strategy.json.
 */

// ─── Series helpers ──────────────────────────────────────────────────────────

function closes(candles) {
  return candles.map((c) => c.close);
}

function emaSeries(values, period) {
  if (values.length < period) return [];
  const k = 2 / (period + 1);
  const result = [values.slice(0, period).reduce((a, b) => a + b, 0) / period];
  for (let i = period; i < values.length; i++) {
    result.push(values[i] * k + result[result.length - 1] * (1 - k));
  }
  return result;
}

// ─── Trend ───────────────────────────────────────────────────────────────────

export function ema(candles, period) {
  const s = emaSeries(closes(candles), period);
  return s.length ? s[s.length - 1] : null;
}

export function sma(candles, period) {
  const c = closes(candles);
  if (c.length < period) return null;
  return c.slice(-period).reduce((a, b) => a + b, 0) / period;
}

export function wma(candles, period) {
  const c = closes(candles);
  if (c.length < period) return null;
  const slice = c.slice(-period);
  const denom = (period * (period + 1)) / 2;
  return slice.reduce((sum, v, i) => sum + v * (i + 1), 0) / denom;
}

// Ichimoku components
export function ichimoku(candles, conversion = 9, base = 26, lagging = 52) {
  if (candles.length < lagging) return null;
  const midpoint = (arr) =>
    (Math.max(...arr.map((c) => c.high)) + Math.min(...arr.map((c) => c.low))) / 2;
  const tenkan = midpoint(candles.slice(-conversion));
  const kijun = midpoint(candles.slice(-base));
  const senkou_a = (tenkan + kijun) / 2;
  const senkou_b = midpoint(candles.slice(-lagging));
  const chikou = candles[candles.length - 1].close;
  return { tenkan, kijun, senkou_a, senkou_b, chikou };
}

// VWAP — session-based, resets at midnight UTC
export function vwap(candles) {
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const session = candles.filter((c) => c.time >= midnight.getTime());
  if (session.length === 0) return null;
  let cumTPV = 0,
    cumVol = 0;
  for (const c of session) {
    cumTPV += ((c.high + c.low + c.close) / 3) * c.volume;
    cumVol += c.volume;
  }
  return cumVol === 0 ? null : cumTPV / cumVol;
}

// Supertrend — returns { value, direction } where direction is 1 (bull) or -1 (bear)
export function supertrend(candles, period = 10, multiplier = 3) {
  if (candles.length < period + 1) return null;
  const atrVal = atr(candles, period);
  if (!atrVal) return null;
  const close = candles[candles.length - 1].close;
  const hl2 = (candles[candles.length - 1].high + candles[candles.length - 1].low) / 2;
  const upperBand = hl2 + multiplier * atrVal;
  const lowerBand = hl2 - multiplier * atrVal;
  const direction = close > lowerBand ? 1 : -1;
  return { value: direction === 1 ? lowerBand : upperBand, direction };
}

// ─── Momentum ─────────────────────────────────────────────────────────────────

export function rsi(candles, period = 14) {
  const c = closes(candles);
  if (c.length < period + 1) return null;
  let gains = 0,
    losses = 0;
  for (let i = c.length - period; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) gains += d;
    else losses -= d;
  }
  const avgG = gains / period,
    avgL = losses / period;
  if (avgL === 0) return 100;
  return 100 - 100 / (1 + avgG / avgL);
}

export function macd(candles, fast = 12, slow = 26, signal = 9) {
  const c = closes(candles);
  if (c.length < slow + signal) return null;
  const fastS = emaSeries(c, fast);
  const slowS = emaSeries(c, slow);
  // Align: slow series is shorter, trim fast to match
  const offset = fastS.length - slowS.length;
  const macdLine = slowS.map((v, i) => fastS[i + offset] - v);
  const signalS = emaSeries(macdLine, signal);
  if (!signalS.length) return null;
  const line = macdLine[macdLine.length - 1];
  const signal_line = signalS[signalS.length - 1];
  return { line, signal_line, histogram: line - signal_line };
}

export function stochastic(candles, k_period = 14, d_period = 3) {
  if (candles.length < k_period + d_period) return null;
  const kValues = [];
  for (let i = k_period - 1; i < candles.length; i++) {
    const slice = candles.slice(i - k_period + 1, i + 1);
    const high = Math.max(...slice.map((c) => c.high));
    const low = Math.min(...slice.map((c) => c.low));
    kValues.push(high === low ? 50 : ((candles[i].close - low) / (high - low)) * 100);
  }
  const k = kValues[kValues.length - 1];
  const d = kValues.slice(-d_period).reduce((a, b) => a + b, 0) / d_period;
  return { k, d };
}

export function cci(candles, period = 20) {
  if (candles.length < period) return null;
  const slice = candles.slice(-period);
  const tp = slice.map((c) => (c.high + c.low + c.close) / 3);
  const mean = tp.reduce((a, b) => a + b, 0) / period;
  const meanDev = tp.reduce((s, v) => s + Math.abs(v - mean), 0) / period;
  return meanDev === 0 ? 0 : (tp[tp.length - 1] - mean) / (0.015 * meanDev);
}

export function williams_r(candles, period = 14) {
  if (candles.length < period) return null;
  const slice = candles.slice(-period);
  const high = Math.max(...slice.map((c) => c.high));
  const low = Math.min(...slice.map((c) => c.low));
  const close = candles[candles.length - 1].close;
  return high === low ? -50 : ((high - close) / (high - low)) * -100;
}

export function roc(candles, period = 12) {
  const c = closes(candles);
  if (c.length <= period) return null;
  return ((c[c.length - 1] - c[c.length - 1 - period]) / c[c.length - 1 - period]) * 100;
}

// ─── Volatility ──────────────────────────────────────────────────────────────

export function atr(candles, period = 14) {
  if (candles.length < period + 1) return null;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const { high: h, low: l } = candles[i];
    const pc = candles[i - 1].close;
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  return trs.slice(-period).reduce((a, b) => a + b, 0) / period;
}

export function bollinger(candles, period = 20, std_mult = 2) {
  const c = closes(candles);
  if (c.length < period) return null;
  const slice = c.slice(-period);
  const middle = slice.reduce((a, b) => a + b, 0) / period;
  const stdDev = Math.sqrt(slice.reduce((s, v) => s + (v - middle) ** 2, 0) / period);
  return { upper: middle + std_mult * stdDev, middle, lower: middle - std_mult * stdDev };
}

export function keltner(candles, period = 20, atr_mult = 2) {
  const middle = ema(candles, period);
  const atrVal = atr(candles, period);
  if (!middle || !atrVal) return null;
  return { upper: middle + atr_mult * atrVal, middle, lower: middle - atr_mult * atrVal };
}

// ─── Volume ──────────────────────────────────────────────────────────────────

export function obv(candles) {
  if (candles.length < 2) return null;
  let val = 0;
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].close > candles[i - 1].close) val += candles[i].volume;
    else if (candles[i].close < candles[i - 1].close) val -= candles[i].volume;
  }
  return val;
}

export function mfi(candles, period = 14) {
  if (candles.length < period + 1) return null;
  const tpv = candles.map((c) => ({
    tp: (c.high + c.low + c.close) / 3,
    volume: c.volume,
  }));
  let posFlow = 0,
    negFlow = 0;
  for (let i = candles.length - period; i < candles.length; i++) {
    const flow = tpv[i].tp * tpv[i].volume;
    if (tpv[i].tp > tpv[i - 1].tp) posFlow += flow;
    else negFlow += flow;
  }
  if (negFlow === 0) return 100;
  return 100 - 100 / (1 + posFlow / negFlow);
}

// ─── Indicator registry ───────────────────────────────────────────────────────

const REGISTRY = {
  ema, sma, wma, vwap, supertrend, ichimoku,
  rsi, macd, stochastic, cci, williams_r, roc,
  atr, bollinger, keltner,
  obv, mfi,
};

/**
 * Compute all indicators declared in a strategy config.
 * Returns a flat context map usable by the evaluator:
 *
 *   { price, prev_price, ema8, prev_ema8, macd_line, prev_macd_line, ... }
 *
 * Compound indicators (macd, bollinger, stochastic, ichimoku) are flattened
 * using `id_key` naming: macd → macd_line, macd_signal_line, macd_histogram.
 *
 * `prev_` variants are computed from candles[0..-2] for crossover detection.
 */
export function computeIndicators(candles, indicatorDefs) {
  if (candles.length < 2) throw new Error("Need at least 2 candles to compute indicators");

  const price = candles[candles.length - 1].close;
  const prevCandles = candles.slice(0, -1);
  const prevPrice = prevCandles[prevCandles.length - 1].close;

  const ctx = { price, prev_price: prevPrice };

  for (const [id, def] of Object.entries(indicatorDefs)) {
    const fn = REGISTRY[def.type];
    if (!fn) throw new Error(`Unknown indicator type: "${def.type}" — available: ${Object.keys(REGISTRY).join(", ")}`);

    const { type, ...params } = def;
    const paramValues = Object.values(params);

    const current = fn(candles, ...paramValues);
    const previous = fn(prevCandles, ...paramValues);

    flattenIntoCtx(ctx, id, current, previous);
  }

  // Derived: pct distance from VWAP — commonly used across strategies
  if (ctx.vwap != null) {
    ctx.pct_from_vwap = Math.abs((price - ctx.vwap) / ctx.vwap) * 100;
    ctx.prev_pct_from_vwap =
      ctx.prev_vwap != null
        ? Math.abs((prevPrice - ctx.prev_vwap) / ctx.prev_vwap) * 100
        : ctx.pct_from_vwap;
  }

  return ctx;
}

function flattenIntoCtx(ctx, id, current, previous) {
  if (current !== null && typeof current === "object") {
    for (const key of Object.keys(current)) {
      ctx[`${id}_${key}`] = current[key];
      ctx[`prev_${id}_${key}`] = previous != null ? previous[key] : current[key];
    }
  } else {
    ctx[id] = current;
    ctx[`prev_${id}`] = previous ?? current;
  }
}
