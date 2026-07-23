/**
 * Config — the single place where rules.json and the environment are loaded,
 * validated, and reconciled. rules.json is the source of truth for strategy and
 * risk; the environment supplies credentials, mode, and optional overrides.
 *
 * Nothing else in the codebase reads process.env or rules.json directly, so a
 * mistake here fails loudly at startup instead of silently mistrading later.
 */

import { readFileSync, existsSync } from "fs";

// ── Minimal .env loader (zero dependencies) ──────────────────────────────────
// Real KEY=VALUE lines only; existing process.env always wins (Railway vars).
export function loadEnv(path = ".env") {
  if (!existsSync(path)) return;
  for (const raw of readFileSync(path, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    // strip an inline comment that isn't inside quotes
    if (!/^["']/.test(val)) val = val.replace(/\s+#.*$/, "").trim();
    val = val.replace(/^["']|["']$/g, "");
    if (key && !(key in process.env)) process.env[key] = val;
  }
}

const DEFAULT_SIGNALS = {
  ema_period: 8,
  rsi_period: 3,
  rsi_long_threshold: 30,
  rsi_short_threshold: 70,
  rsi_exit_level: 50,
  max_dist_from_vwap_pct: 1.5,
};

const DEFAULT_RISK = {
  risk_per_trade_pct: 1,
  stop_loss_pct: 0.3,
  take_profit_pct: 0.6,
  circuit_breaker: {
    max_daily_loss_pct: 3,
    max_consecutive_losses: 4,
  },
};

// Approximate minutes per timeframe, for the cron-coherence warning.
const TF_MINUTES = {
  "1m": 1, "3m": 3, "5m": 5, "15m": 15, "30m": 30,
  "1H": 60, "2H": 120, "4H": 240, "1D": 1440, "1W": 10080,
};

export function loadRules(path = "rules.json") {
  if (!existsSync(path)) {
    throw new Error(`rules.json not found at ${path} — the strategy source of truth is missing.`);
  }
  let rules;
  try {
    rules = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`rules.json is not valid JSON: ${e.message}`);
  }
  // Merge declared values over defaults so an older/short rules.json still runs,
  // but anything the strategy actually reads is guaranteed present.
  rules.signals = { ...DEFAULT_SIGNALS, ...(rules.signals || {}) };
  rules.risk = {
    ...DEFAULT_RISK,
    ...(rules.risk || {}),
    circuit_breaker: { ...DEFAULT_RISK.circuit_breaker, ...((rules.risk || {}).circuit_breaker || {}) },
  };
  validateRules(rules);
  return rules;
}

// Loud validation — throws on anything that would make the safety check lie.
export function validateRules(rules) {
  const errors = [];
  if (!rules.strategy?.name) errors.push("strategy.name is required");
  if (!Array.isArray(rules.watchlist) || rules.watchlist.length === 0)
    errors.push("watchlist must be a non-empty array");
  if (!rules.default_timeframe || !(rules.default_timeframe in TF_MINUTES))
    errors.push(`default_timeframe must be one of ${Object.keys(TF_MINUTES).join(", ")}`);
  const s = rules.signals;
  for (const k of ["ema_period", "rsi_period"]) {
    if (!(s[k] > 0)) errors.push(`signals.${k} must be a positive number`);
  }
  if (!(s.rsi_long_threshold < s.rsi_short_threshold))
    errors.push("signals.rsi_long_threshold must be below rsi_short_threshold");
  if (!(rules.risk.risk_per_trade_pct > 0)) errors.push("risk.risk_per_trade_pct must be positive");
  if (!(rules.risk.stop_loss_pct > 0)) errors.push("risk.stop_loss_pct must be positive");
  if (errors.length) {
    throw new Error("Invalid rules.json:\n  - " + errors.join("\n  - "));
  }
  return true;
}

function num(name, fallback) {
  const v = process.env[name];
  if (v == null || v === "") return fallback;
  const n = parseFloat(v);
  if (Number.isNaN(n)) throw new Error(`Env ${name}="${v}" is not a number`);
  return n;
}

export function loadConfig({ envPath = ".env", rulesPath = "rules.json" } = {}) {
  loadEnv(envPath);
  const rules = loadRules(rulesPath);

  const config = {
    // rules.json drives strategy/watchlist/timeframe; env may override symbol/timeframe.
    watchlist: process.env.SYMBOL ? [process.env.SYMBOL] : rules.watchlist,
    timeframe: process.env.TIMEFRAME || rules.default_timeframe,
    portfolioValue: num("PORTFOLIO_VALUE_USD", 1000),
    maxTradeSizeUSD: num("MAX_TRADE_SIZE_USD", 100),
    maxTradesPerDay: num("MAX_TRADES_PER_DAY", 3),
    paperTrading: process.env.PAPER_TRADING !== "false",
    tradeMode: process.env.TRADE_MODE || "spot",
    notifyWebhook: process.env.NOTIFY_WEBHOOK_URL || null,
    bitget: {
      apiKey: process.env.BITGET_API_KEY,
      secretKey: process.env.BITGET_SECRET_KEY,
      passphrase: process.env.BITGET_PASSPHRASE,
      baseUrl: process.env.BITGET_BASE_URL || "https://api.bitget.com",
    },
    rules,
  };

  config.warnings = coherenceWarnings(config);
  return config;
}

// Non-fatal coherence checks — surfaced at startup so silent drift is visible.
export function coherenceWarnings(config, cronSchedule = null) {
  const w = [];
  const tfMin = TF_MINUTES[config.timeframe];
  if (config.tradeMode === "spot") {
    // spot can't hold shorts — warn if the strategy expects to short on spot.
    // (enforced hard in the executor; this is just early visibility)
  }
  if (cronSchedule && tfMin) {
    const cronMin = cronIntervalMinutes(cronSchedule);
    if (cronMin && cronMin > tfMin * 3) {
      w.push(
        `Cron runs every ~${cronMin}m but timeframe is ${config.timeframe} (~${tfMin}m); ` +
          `signals may be stale between runs.`,
      );
    }
  }
  return w;
}

// Rough interval of a "0 */N * * *" or "0 * * * *" style cron, in minutes.
export function cronIntervalMinutes(cron) {
  const parts = cron.trim().split(/\s+/);
  if (parts.length < 5) return null;
  const [min, hour] = parts;
  if (hour === "*") return 60;
  const m = hour.match(/^\*\/(\d+)$/);
  if (m) return parseInt(m[1], 10) * 60;
  if (/^\d+$/.test(hour) && /^\d+$/.test(min)) return 1440; // once a day
  return null;
}

export { TF_MINUTES, DEFAULT_SIGNALS, DEFAULT_RISK };
