/**
 * Market data — Binance public API (free, no auth required).
 * Automatically calculates the minimum candle count needed for VWAP + indicator warmup.
 */

const BINANCE_INTERVAL_MAP = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
  "1H": "1h", "4H": "4h", "1D": "1d", "1W": "1w",
};

const CANDLES_PER_DAY = {
  "1m": 1440, "3m": 480, "5m": 288, "15m": 96, "30m": 48,
  "1H": 24, "4H": 6, "1D": 1, "1W": 1,
};

export function candlesNeeded(timeframe, indicatorDefs = {}) {
  // Warmup for VWAP: needs all candles since midnight
  const sessionCandles = CANDLES_PER_DAY[timeframe] ?? 100;

  // Warmup for indicators: extract the largest period declared
  let maxPeriod = 50;
  for (const def of Object.values(indicatorDefs)) {
    for (const val of Object.values(def)) {
      if (typeof val === "number" && val > maxPeriod) maxPeriod = val;
    }
  }

  // Add a buffer so cross-detection has a previous-bar value available
  return Math.max(sessionCandles + 20, maxPeriod * 3 + 20);
}

export async function fetchWithRetry(url, options = {}, retries = 3) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetch(url, options);
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        const delay = 1000 * 2 ** attempt;
        console.log(`  Fetch failed (attempt ${attempt + 1}/${retries + 1}), retrying in ${delay / 1000}s…`);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
  throw lastErr;
}

export async function fetchCandles(symbol, timeframe, indicatorDefs = {}) {
  const limit = candlesNeeded(timeframe, indicatorDefs);
  const interval = BINANCE_INTERVAL_MAP[timeframe] ?? "1m";
  const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
  const res = await fetchWithRetry(url);
  if (!res.ok) throw new Error(`Binance API error: ${res.status} — ${await res.text()}`);
  const raw = await res.json();
  return raw.map((k) => ({
    time: k[0],
    open: parseFloat(k[1]),
    high: parseFloat(k[2]),
    low: parseFloat(k[3]),
    close: parseFloat(k[4]),
    volume: parseFloat(k[5]),
  }));
}
