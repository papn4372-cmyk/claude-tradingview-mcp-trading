/**
 * Strategy runner — one complete cycle: fetch → indicators → exit check → entry check → execute.
 *
 * This is the engine. It never changes regardless of what strategy you load.
 * Everything strategy-specific lives in strategy.json.
 */

import { computeIndicators } from "./indicators.js";
import { evalEntry } from "./evaluator.js";
import { fetchCandles } from "./data.js";
import { calcTradeSize } from "./risk.js";
import {
  loadPositions, savePositions,
  getOpenPosition, countOpenPositions,
  checkExits, addPosition, closePositionRecord,
} from "./positions.js";
import { logDecision, countTodaysTrades } from "./logger.js";

export async function runStrategy(strategy, exchange) {
  const { market, indicators: indicatorDefs, entry, exit: exitDef, risk } = strategy;
  const { symbol, timeframe } = market;

  console.log(`\nSymbol: ${symbol} | Timeframe: ${timeframe}`);

  // ── Market data ───────────────────────────────────────────────────────────────
  console.log("\n── Market data ──────────────────────────────────────────\n");
  const candles = await fetchCandles(symbol, timeframe, indicatorDefs);

  // ── Indicators ────────────────────────────────────────────────────────────────
  const ctx = computeIndicators(candles, indicatorDefs);
  const { price } = ctx;

  console.log(`  Price:   $${price.toFixed(2)}`);
  for (const [id, val] of Object.entries(ctx)) {
    if (id.startsWith("prev_") || id === "price") continue;
    const display = typeof val === "number" ? val.toFixed(4) : JSON.stringify(val);
    console.log(`  ${id.padEnd(20)} ${display}`);
  }

  // ── Open position — check exits first ─────────────────────────────────────────
  const positions = loadPositions();
  const openPos = getOpenPosition(positions, symbol);

  if (openPos) {
    console.log("\n── Open position ────────────────────────────────────────\n");
    console.log(`  ${openPos.side.toUpperCase()} @ $${openPos.entryPrice.toFixed(2)}  size $${openPos.size.toFixed(2)}`);

    const { shouldClose, reason } = checkExits(openPos, price, ctx, exitDef ?? {});

    if (shouldClose) {
      console.log(`  → Exit: ${reason}`);
      try {
        const closeOrder = await exchange.closePosition(symbol, openPos.side, openPos.size, price);
        const closed = closePositionRecord(positions, symbol);
        savePositions(positions);
        logDecision({
          type: "exit",
          symbol, price, tradeSize: openPos.size, orderId: closeOrder.orderId,
          paperTrading: exchange.name === "Paper",
          exchange: exchange.name,
          originalSide: openPos.side,
          reason,
        });
        console.log(`  ✅ Closed — ${closeOrder.orderId}`);
      } catch (err) {
        console.log(`  ❌ Close failed: ${err.message}`);
      }
      return; // never enter a new position the same bar we close
    }

    const pnlPct = openPos.side === "buy"
      ? ((price - openPos.entryPrice) / openPos.entryPrice) * 100
      : ((openPos.entryPrice - price) / openPos.entryPrice) * 100;
    console.log(`  Holding — unrealised P&L: ${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(2)}%`);
    return;
  }

  // ── Entry evaluation ──────────────────────────────────────────────────────────
  console.log("\n── Entry conditions ─────────────────────────────────────\n");
  const { side, results } = evalEntry(entry, ctx);

  for (const r of results) {
    console.log(`  ${r.pass ? "✅" : "🚫"} ${r.label}`);
    console.log(`     Required: ${r.required} | Actual: ${r.actual}`);
  }

  if (!side) {
    console.log("\n  No signal — conditions not met.");
    logDecision({
      type: "blocked", symbol, price, tradeSize: 0,
      paperTrading: exchange.name === "Paper", exchange: exchange.name,
      conditions: results, reason: "Entry conditions not met",
    });
    return;
  }

  // Spot mode cannot go short
  if (side === "sell" && (process.env.TRADE_MODE ?? "spot") === "spot") {
    console.log("\n  🚫 BEARISH signal — TRADE_MODE=spot cannot short. Set TRADE_MODE=futures to enable.");
    logDecision({
      type: "skipped", symbol, price, side, tradeSize: 0,
      paperTrading: exchange.name === "Paper", exchange: exchange.name,
      reason: "Bearish signal blocked — spot mode cannot short",
    });
    return;
  }

  console.log(`\n  ✅ Signal: ${side.toUpperCase()}`);

  // ── Limits ────────────────────────────────────────────────────────────────────
  console.log("\n── Risk limits ──────────────────────────────────────────\n");
  const isPaper = exchange.name === "Paper";
  const todayCount = countTodaysTrades(isPaper);
  const maxDaily = risk.max_trades_per_day ?? Infinity;
  const maxOpen = risk.max_open_positions ?? 1;
  const openCount = countOpenPositions(positions);

  console.log(`  Trades today: ${todayCount}/${maxDaily === Infinity ? "∞" : maxDaily}`);
  console.log(`  Open positions: ${openCount}/${maxOpen}`);

  if (todayCount >= maxDaily) {
    console.log(`  🚫 Daily trade limit reached.`);
    logDecision({ type: "skipped", symbol, price, side, tradeSize: 0, paperTrading: isPaper, exchange: exchange.name, reason: "Daily trade limit reached" });
    return;
  }
  if (openCount >= maxOpen) {
    console.log(`  🚫 Max open positions reached.`);
    logDecision({ type: "skipped", symbol, price, side, tradeSize: 0, paperTrading: isPaper, exchange: exchange.name, reason: "Max open positions reached" });
    return;
  }

  // ── Position size ─────────────────────────────────────────────────────────────
  const portfolioValue = parseFloat(process.env.PORTFOLIO_VALUE_USD ?? "1000");
  const tradeSize = calcTradeSize(risk, portfolioValue, ctx);
  console.log(`  Trade size: $${tradeSize.toFixed(2)}`);

  // ── Execute ───────────────────────────────────────────────────────────────────
  const sideLabel = side === "sell" ? "SELL (SHORT)" : "BUY (LONG)";
  console.log(`\n── ${isPaper ? "📋 PAPER" : "🔴 LIVE"} order — ${sideLabel} $${tradeSize.toFixed(2)} ${symbol} ──\n`);

  try {
    const order = await exchange.placeOrder(symbol, side, tradeSize, price);
    addPosition(positions, { symbol, side, entryPrice: price, size: tradeSize, orderId: order.orderId, timestamp: new Date().toISOString() });
    savePositions(positions);
    logDecision({
      type: "entry", symbol, side, price, tradeSize, orderId: order.orderId,
      orderPlaced: true, paperTrading: isPaper, exchange: exchange.name,
      conditions: results, indicators: ctx,
    });
    console.log(`  ✅ Order placed — ${order.orderId}`);
  } catch (err) {
    console.log(`  ❌ Order failed: ${err.message}`);
    logDecision({
      type: "entry", symbol, side, price, tradeSize, orderPlaced: false,
      paperTrading: isPaper, exchange: exchange.name,
      conditions: results, error: err.message,
    });
  }
}
