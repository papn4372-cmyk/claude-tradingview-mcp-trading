/**
 * Market data — Binance public klines (free, no auth). Retries transient
 * failures so a single network blip doesn't silently drop a symbol's node.
 */

const INTERVAL_MAP = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
  "1H": "1h", "2H": "2h", "4H": "4h", "1D": "1d", "1W": "1w",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchCandles(symbol, timeframe, limit = 500, { retries = 3, fetchImpl = fetch } = {}) {
  const interval = INTERVAL_MAP[timeframe];
  if (!interval) throw new Error(`Unsupported timeframe: ${timeframe}`);
  const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(url);
      if (!res.ok) throw new Error(`Binance API ${res.status} for ${symbol}`);
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error(`Unexpected Binance payload for ${symbol}`);
      return data.map((k) => ({
        time: k[0],
        open: parseFloat(k[1]),
        high: parseFloat(k[2]),
        low: parseFloat(k[3]),
        close: parseFloat(k[4]),
        volume: parseFloat(k[5]),
      }));
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await sleep(2 ** attempt * 500);
    }
  }
  throw new Error(`fetchCandles(${symbol}) failed after ${retries + 1} attempts: ${lastErr.message}`);
}

export { INTERVAL_MAP };
