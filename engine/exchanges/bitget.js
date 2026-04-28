/**
 * BitGet exchange adapter.
 * Supports both spot (/api/v2/spot/) and futures (/api/v2/mix/) modes.
 */

import crypto from "crypto";
import { fetchWithRetry } from "../data.js";

export class BitGetExchange {
  constructor() {
    this.apiKey = process.env.BITGET_API_KEY;
    this.secretKey = process.env.BITGET_SECRET_KEY;
    this.passphrase = process.env.BITGET_PASSPHRASE;
    this.baseUrl = process.env.BITGET_BASE_URL ?? "https://api.bitget.com";
    this.tradeMode = process.env.TRADE_MODE ?? "spot";
    this.name = "BitGet";
  }

  sign(timestamp, method, path, body = "") {
    return crypto
      .createHmac("sha256", this.secretKey)
      .update(`${timestamp}${method}${path}${body}`)
      .digest("base64");
  }

  authHeaders(method, path, body = "") {
    const timestamp = Date.now().toString();
    return {
      "Content-Type": "application/json",
      "ACCESS-KEY": this.apiKey,
      "ACCESS-SIGN": this.sign(timestamp, method, path, body),
      "ACCESS-TIMESTAMP": timestamp,
      "ACCESS-PASSPHRASE": this.passphrase,
    };
  }

  async placeOrder(symbol, side, sizeUSD, price) {
    const quantity = (sizeUSD / price).toFixed(6);
    const path =
      this.tradeMode === "spot"
        ? "/api/v2/spot/trade/placeOrder"
        : "/api/v2/mix/order/placeOrder";

    const bodyObj = {
      symbol,
      side,
      orderType: "market",
      quantity,
      ...(this.tradeMode === "futures" && {
        productType: "USDT-FUTURES",
        marginMode: "isolated",
        marginCoin: "USDT",
      }),
    };
    const body = JSON.stringify(bodyObj);

    const res = await fetchWithRetry(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: this.authHeaders("POST", path, body),
      body,
    });

    const data = await res.json();
    if (data.code !== "00000") throw new Error(`BitGet order failed: ${data.msg}`);
    return { orderId: data.data?.ordId ?? data.data?.orderId ?? `BG-${Date.now()}` };
  }

  async closePosition(symbol, openSide, sizeUSD, price) {
    const closeSide = openSide === "buy" ? "sell" : "buy";
    return this.placeOrder(symbol, closeSide, sizeUSD, price);
  }

  async getBalance(coin = "USDT") {
    const path = this.tradeMode === "spot"
      ? `/api/v2/spot/account/assets?coin=${coin}`
      : `/api/v2/mix/account/account?productType=USDT-FUTURES&marginCoin=${coin}`;
    const res = await fetchWithRetry(`${this.baseUrl}${path}`, {
      headers: this.authHeaders("GET", path),
    });
    const data = await res.json();
    if (data.code !== "00000") throw new Error(`BitGet balance failed: ${data.msg}`);
    const asset = Array.isArray(data.data) ? data.data[0] : data.data;
    return parseFloat(asset?.available ?? asset?.availableAmount ?? 0);
  }
}
