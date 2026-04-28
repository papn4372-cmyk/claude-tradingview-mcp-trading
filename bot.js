/**
 * Claude Trading Bot — entry point.
 *
 * The engine lives in engine/. The strategy lives in strategy.json (or any
 * JSON file you pass as an argument). Bot logic never changes — only the
 * strategy file does.
 *
 *   node bot.js                          run with strategy.json
 *   node bot.js my-strategy.json         run with a custom strategy file
 *   node bot.js --tax-summary            print trade summary
 *   node bot.js --list-indicators        print all available indicators
 */

import "dotenv/config";
import { readFileSync, existsSync, writeFileSync } from "fs";
import { execSync } from "child_process";
import { runStrategy } from "./engine/runner.js";
import { BitGetExchange } from "./engine/exchanges/bitget.js";
import { PaperExchange } from "./engine/exchanges/paper.js";
import { initCsv, printTaxSummary } from "./engine/logger.js";

// ─── CLI flags ────────────────────────────────────────────────────────────────

if (process.argv.includes("--tax-summary")) {
  printTaxSummary();
  process.exit(0);
}

if (process.argv.includes("--list-indicators")) {
  const { REGISTRY } = await import("./engine/indicators.js");
  console.log("\nAvailable indicators:\n");
  // REGISTRY is not exported — list via known exports
  console.log("  Trend:      ema, sma, wma, vwap, supertrend, ichimoku");
  console.log("  Momentum:   rsi, macd, stochastic, cci, williams_r, roc");
  console.log("  Volatility: atr, bollinger, keltner");
  console.log("  Volume:     obv, mfi");
  console.log("\nReference any by name in strategy.json → indicators.\n");
  process.exit(0);
}

// ─── Onboarding ───────────────────────────────────────────────────────────────

function checkOnboarding() {
  const required = ["BITGET_API_KEY", "BITGET_SECRET_KEY", "BITGET_PASSPHRASE"];
  const missing = required.filter((k) => !process.env[k]);
  const paperTrading = process.env.PAPER_TRADING !== "false";

  if (!paperTrading && missing.length > 0) {
    const envFile = ".env";
    if (!existsSync(envFile)) {
      writeFileSync(envFile,
        "BITGET_API_KEY=\nBITGET_SECRET_KEY=\nBITGET_PASSPHRASE=\nPORTFOLIO_VALUE_USD=1000\nPAPER_TRADING=true\nTRADE_MODE=spot\n"
      );
    }
    const cmd = process.platform === "win32" ? `start "" "${envFile}"` : process.platform === "darwin" ? `open "${envFile}"` : `xdg-open "${envFile}"`;
    try { execSync(cmd); } catch {}
    console.log(`\n⚠️  PAPER_TRADING=false but credentials missing: ${missing.join(", ")}`);
    console.log("Add them to .env, then re-run.\n");
    process.exit(0);
  }
}

// ─── Load strategy ────────────────────────────────────────────────────────────

const strategyArg = process.argv.slice(2).find((a) => a.endsWith(".json") && !a.startsWith("--"));
const strategyFile = strategyArg ?? "strategy.json";

if (!existsSync(strategyFile)) {
  console.error(`\n❌ Strategy file not found: ${strategyFile}`);
  console.error("   Create strategy.json or pass a path: node bot.js my-strategy.json\n");
  process.exit(1);
}

const strategy = JSON.parse(readFileSync(strategyFile, "utf8"));

// ─── Run ─────────────────────────────────────────────────────────────────────

async function run() {
  checkOnboarding();
  initCsv();

  const paperTrading = process.env.PAPER_TRADING !== "false";
  const exchange = paperTrading ? new PaperExchange() : new BitGetExchange();

  console.log("═══════════════════════════════════════════════════════════");
  console.log(`  ${strategy.name}`);
  console.log(`  ${new Date().toISOString()}`);
  console.log(`  Mode: ${paperTrading ? "📋 PAPER TRADING" : "🔴 LIVE TRADING"}`);
  console.log("═══════════════════════════════════════════════════════════");

  await runStrategy(strategy, exchange);

  console.log("\n═══════════════════════════════════════════════════════════\n");
}

run().catch((err) => {
  console.error("\n❌ Bot error:", err.message);
  process.exit(1);
});
