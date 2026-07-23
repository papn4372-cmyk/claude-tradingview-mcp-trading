/**
 * Indicators — pure functions over a candle array.
 *
 * A candle is: { time, open, high, low, close, volume }.
 * Every function is side-effect free and independently unit-tested so the
 * strategy layer can trust the numbers it's handed.
 */

// Exponential moving average of the last value in `values`, seeded with an SMA.
export function ema(values, period) {
  if (!Array.isArray(values) || values.length < period || period < 1) return null;
  const k = 2 / (period + 1);
  let e = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) {
    e = values[i] * k + e * (1 - k);
  }
  return e;
}

// Full EMA series (same length as input, null until enough data). Used by MACD.
export function emaSeries(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period || period < 1) return out;
  const k = 2 / (period + 1);
  let e = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = e;
  for (let i = period; i < values.length; i++) {
    e = values[i] * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}

// RSI over the last `period` changes (simple-average form — fast and matches
// the fast/sensitive RSI(3) the demo strategy relies on).
export function rsi(closes, period = 14) {
  if (!Array.isArray(closes) || closes.length < period + 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

// Session VWAP — resets at midnight UTC, matching how session VWAP is drawn on
// TradingView. Returns null when the current session has no candles yet.
export function vwap(candles, now = Date.now()) {
  const midnight = new Date(now);
  midnight.setUTCHours(0, 0, 0, 0);
  const session = candles.filter((c) => c.time >= midnight.getTime());
  if (session.length === 0) return null;
  let tpv = 0;
  let vol = 0;
  for (const c of session) {
    const typical = (c.high + c.low + c.close) / 3;
    tpv += typical * c.volume;
    vol += c.volume;
  }
  return vol === 0 ? null : tpv / vol;
}

// MACD line, signal line, and histogram. The README advertises MACD; this makes
// it real and available to strategies that declare it.
export function macd(closes, fast = 12, slow = 26, signalPeriod = 9) {
  if (closes.length < slow + signalPeriod) return null;
  const fastSeries = emaSeries(closes, fast);
  const slowSeries = emaSeries(closes, slow);
  const macdSeries = closes.map((_, i) =>
    fastSeries[i] != null && slowSeries[i] != null ? fastSeries[i] - slowSeries[i] : null,
  );
  const defined = macdSeries.filter((v) => v != null);
  const signalSeries = emaSeries(defined, signalPeriod);
  const macdLine = defined[defined.length - 1];
  const signal = signalSeries[signalSeries.length - 1];
  if (macdLine == null || signal == null) return null;
  return { macd: macdLine, signal, histogram: macdLine - signal };
}

// Average True Range — used for volatility-aware stops if a strategy opts in.
export function atr(candles, period = 14) {
  if (candles.length < period + 1) return null;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    trs.push(
      Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose)),
    );
  }
  const window = trs.slice(-period);
  return window.reduce((a, b) => a + b, 0) / window.length;
}
