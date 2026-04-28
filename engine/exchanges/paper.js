/**
 * Paper trading adapter — simulates orders without touching a real exchange.
 * Drop-in replacement for any real exchange adapter.
 */

export class PaperExchange {
  constructor() {
    this.name = "Paper";
  }

  async placeOrder(symbol, side, sizeUSD, price) {
    const orderId = `PAPER-${Date.now()}`;
    console.log(
      `  📋 PAPER: ${side.toUpperCase()} ${symbol}  qty=${(sizeUSD / price).toFixed(6)}  ~$${sizeUSD.toFixed(2)} @ $${price.toFixed(2)}`,
    );
    return { orderId };
  }

  async closePosition(symbol, openSide, sizeUSD, price) {
    const closeSide = openSide === "buy" ? "sell" : "buy";
    return this.placeOrder(symbol, closeSide, sizeUSD, price);
  }

  async getBalance() {
    return parseFloat(process.env.PORTFOLIO_VALUE_USD ?? "1000");
  }
}
