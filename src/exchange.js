/**
 * Exchange — order execution. One interface, two backends:
 *   - paper: simulates a fill at the given price (no network, no risk)
 *   - live:  signs and sends a BitGet market order (spot or futures)
 *
 * Crucially this supports both BUY and SELL. The original could only buy, which
 * made closing a position — and shorting — impossible.
 */

import crypto from "crypto";

const FEE_RATE = 0.001; // 0.1% taker, matches the estimate written to trades.csv

function sign(secretKey, timestamp, method, path, body = "") {
  return crypto
    .createHmac("sha256", secretKey)
    .update(`${timestamp}${method}${path}${body}`)
    .digest("base64");
}

/**
 * Place a market order. `side` is "buy" or "sell".
 * Returns a normalized fill: { orderId, price, qty, fee, paper }.
 */
export async function placeOrder({ config, symbol, side, sizeUSD, price }, { fetchImpl = fetch } = {}) {
  const qty = parseFloat((sizeUSD / price).toFixed(6));
  const fee = sizeUSD * FEE_RATE;

  if (config.paperTrading) {
    return { orderId: `PAPER-${Date.now()}`, price, qty, fee, paper: true };
  }

  const path =
    config.tradeMode === "spot"
      ? "/api/v2/spot/trade/placeOrder"
      : "/api/v2/mix/order/placeOrder";
  const timestamp = Date.now().toString();
  const body = JSON.stringify({
    symbol,
    side,
    orderType: "market",
    quantity: String(qty),
    ...(config.tradeMode === "futures" && {
      productType: "USDT-FUTURES",
      marginMode: "isolated",
      marginCoin: "USDT",
    }),
  });
  const signature = sign(config.bitget.secretKey, timestamp, "POST", path, body);

  const res = await fetchImpl(`${config.bitget.baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "ACCESS-KEY": config.bitget.apiKey,
      "ACCESS-SIGN": signature,
      "ACCESS-TIMESTAMP": timestamp,
      "ACCESS-PASSPHRASE": config.bitget.passphrase,
    },
    body,
  });
  const data = await res.json();
  if (data.code !== "00000") throw new Error(`BitGet order failed: ${data.msg || JSON.stringify(data)}`);
  return { orderId: data.data?.orderId, price, qty, fee, paper: false };
}

// The order side that closes a position of the given direction.
export function closingSide(direction) {
  return direction === "long" ? "sell" : "buy";
}

// The order side that opens a position in the given direction.
export function openingSide(direction) {
  return direction === "long" ? "buy" : "sell";
}

export { FEE_RATE };
