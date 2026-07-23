/**
 * Coherence checks — the guardrail against the class of drift that caused the
 * original bugs (config that contradicts itself, docs that claim features the
 * code lacks). Run via `npm run check` or `node bot.js --check`. Non-zero exit
 * on any violation so it can gate CI.
 */

import { readFileSync, existsSync } from "fs";
import { loadRules, TF_MINUTES, cronIntervalMinutes } from "../src/config.js";

function read(path) {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

function envValue(text, key) {
  if (!text) return null;
  const m = text.match(new RegExp(`^${key}=([^\\s#]+)`, "m"));
  return m ? m[1] : null;
}

export function runChecks() {
  const problems = [];
  const ok = [];

  // 1. rules.json is present and valid (throws with detail if not)
  let rules;
  try {
    rules = loadRules("rules.json");
    ok.push("rules.json is valid and drives the strategy");
  } catch (e) {
    problems.push(e.message);
    console.log(report(ok, problems));
    return false;
  }

  const rulesTf = rules.default_timeframe;

  // 2. .env.example timeframe agrees with rules.json (no contradiction)
  const envTf = envValue(read(".env.example"), "TIMEFRAME");
  if (envTf && envTf !== rulesTf) {
    problems.push(`.env.example TIMEFRAME=${envTf} contradicts rules.json default_timeframe=${rulesTf}`);
  } else {
    ok.push(`timeframe consistent (${rulesTf})`);
  }

  // 3. railway cron cadence is coherent with the timeframe
  const railway = read("railway.json");
  if (railway) {
    try {
      const cron = JSON.parse(railway).deploy?.cronSchedule;
      if (cron) {
        const cronMin = cronIntervalMinutes(cron);
        const tfMin = TF_MINUTES[rulesTf];
        if (cronMin && tfMin && cronMin > tfMin * 3) {
          problems.push(`railway cron "${cron}" (~${cronMin}m) is much slower than timeframe ${rulesTf} (~${tfMin}m)`);
        } else {
          ok.push(`cron cadence coherent with timeframe`);
        }
      }
    } catch (e) {
      problems.push(`railway.json is not valid JSON: ${e.message}`);
    }
  }

  // 4. watchlist is non-empty (it is wired and read by the bot)
  if (Array.isArray(rules.watchlist) && rules.watchlist.length) {
    ok.push(`watchlist wired (${rules.watchlist.join(", ")})`);
  } else {
    problems.push("watchlist is empty or missing");
  }

  // 5. README must not advertise features the code lacks
  const readme = read("README.md");
  if (readme) {
    if (/calculates?\s+MACD/i.test(readme) && !existsSync("src/indicators.js")) {
      problems.push("README claims MACD but src/indicators.js is missing");
    }
    if (/run the backtest/i.test(readme) && !existsSync("src/backtest.js")) {
      problems.push("README says 'run the backtest' but no backtest exists");
    } else if (/backtest/i.test(readme)) {
      ok.push("backtest referenced in README exists");
    }
    // strategy attribution should match rules.json sources
    const sources = rules.strategy?.sources || [];
    if (sources.length && !sources.some((s) => readme.includes(s.split(" ")[0]))) {
      problems.push(`README strategy attribution doesn't match rules.json sources (${sources.join(", ")})`);
    }
  }

  console.log(report(ok, problems));
  return problems.length === 0;
}

function report(ok, problems) {
  const lines = ["\n── Coherence Check ─────────────────────────────────────\n"];
  for (const o of ok) lines.push(`  ✅ ${o}`);
  for (const p of problems) lines.push(`  ❌ ${p}`);
  lines.push(problems.length ? `\n  ${problems.length} problem(s) found.\n` : "\n  All checks passed.\n");
  return lines.join("\n");
}

// Run standalone
if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(runChecks() ? 0 : 1);
}
