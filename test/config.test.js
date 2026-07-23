import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { loadEnv, validateRules, cronIntervalMinutes, DEFAULT_SIGNALS, DEFAULT_RISK } from "../src/config.js";

function baseRules(over = {}) {
  return {
    strategy: { name: "x" },
    watchlist: ["BTCUSDT"],
    default_timeframe: "4H",
    signals: { ...DEFAULT_SIGNALS },
    risk: JSON.parse(JSON.stringify(DEFAULT_RISK)),
    ...over,
  };
}

test("loadEnv parses KEY=VALUE and strips quotes/inline comments", () => {
  const dir = mkdtempSync(join(tmpdir(), "env-"));
  const p = join(dir, ".env");
  writeFileSync(p, '# comment\nFOO_TEST=bar\nQUOTED_TEST="hello world"\nNUM_TEST=5 # inline\n');
  delete process.env.FOO_TEST; delete process.env.QUOTED_TEST; delete process.env.NUM_TEST;
  loadEnv(p);
  assert.equal(process.env.FOO_TEST, "bar");
  assert.equal(process.env.QUOTED_TEST, "hello world");
  assert.equal(process.env.NUM_TEST, "5");
});

test("loadEnv never overrides an already-set variable (Railway wins)", () => {
  const dir = mkdtempSync(join(tmpdir(), "env-"));
  const p = join(dir, ".env");
  process.env.PRESET_TEST = "keep";
  writeFileSync(p, "PRESET_TEST=override\n");
  loadEnv(p);
  assert.equal(process.env.PRESET_TEST, "keep");
});

test("validateRules accepts a well-formed strategy", () => {
  assert.equal(validateRules(baseRules()), true);
});

test("validateRules rejects an empty watchlist", () => {
  assert.throws(() => validateRules(baseRules({ watchlist: [] })), /watchlist/);
});

test("validateRules rejects an unknown timeframe", () => {
  assert.throws(() => validateRules(baseRules({ default_timeframe: "7H" })), /default_timeframe/);
});

test("validateRules rejects RSI thresholds that cross", () => {
  const r = baseRules();
  r.signals.rsi_long_threshold = 80;
  r.signals.rsi_short_threshold = 20;
  assert.throws(() => validateRules(r), /rsi_long_threshold/);
});

test("cronIntervalMinutes reads common schedules", () => {
  assert.equal(cronIntervalMinutes("0 */4 * * *"), 240);
  assert.equal(cronIntervalMinutes("0 * * * *"), 60);
  assert.equal(cronIntervalMinutes("0 9 * * *"), 1440);
});
