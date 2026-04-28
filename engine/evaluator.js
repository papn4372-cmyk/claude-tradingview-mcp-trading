/**
 * Condition evaluator — interprets declarative strategy conditions against an indicator context.
 *
 * ── Condition forms ──────────────────────────────────────────────────────────
 *
 *  Leaf (compare indicator to literal):
 *    { "left": "rsi3",  "op": "<",  "value": 30,    "label": "RSI below 30" }
 *
 *  Leaf (compare two indicators):
 *    { "left": "price", "op": ">",  "right": "ema8", "label": "Price above EMA(8)" }
 *
 *  Leaf (distance-based operators):
 *    { "left": "price", "op": "pct_within", "right": "vwap", "value": 1.5 }
 *    { "left": "price", "op": "pct_above",  "right": "vwap", "value": 2.0 }
 *    { "left": "price", "op": "pct_below",  "right": "vwap", "value": 2.0 }
 *
 *  Crossover (requires prev_ context values):
 *    { "left": "macd_line", "op": "cross_above", "right": "macd_signal_line" }
 *    { "left": "price",     "op": "cross_below",  "right": "ema50" }
 *
 * ── Logic composites ─────────────────────────────────────────────────────────
 *
 *  AND:  { "all": [ ...conditions ] }
 *  OR:   { "any": [ ...conditions ] }
 *  NOT:  { "not": condition }
 *
 * ── Labels ───────────────────────────────────────────────────────────────────
 *  Any condition can have an optional "label" string. evalVerbose() collects
 *  these for display in the safety-check output.
 */

const OPS = {
  "<":  (a, b) => a < b,
  ">":  (a, b) => a > b,
  "<=": (a, b) => a <= b,
  ">=": (a, b) => a >= b,
  "==": (a, b) => Math.abs(a - b) < 1e-10,
  "!=": (a, b) => Math.abs(a - b) >= 1e-10,

  // Crossover: prev must be on the other side
  "cross_above": (a, b, pa, pb) => pa <= pb && a > b,
  "cross_below": (a, b, pa, pb) => pa >= pb && a < b,

  // Distance-based
  "pct_within": (a, b, _pa, _pb, value) => Math.abs((a - b) / b) * 100 < value,
  "pct_above":  (a, b, _pa, _pb, value) => ((a - b) / b) * 100 > value,
  "pct_below":  (a, b, _pa, _pb, value) => ((b - a) / b) * 100 > value,
};

function resolve(key, ctx) {
  if (typeof key === "number") return key;
  if (key in ctx) return ctx[key];
  throw new Error(`Unknown indicator or field in condition: "${key}"\nAvailable: ${Object.keys(ctx).filter(k => !k.startsWith("prev_")).join(", ")}`);
}

function resolvePrev(key, ctx) {
  const prevKey = `prev_${key}`;
  if (prevKey in ctx) return ctx[prevKey];
  return resolve(key, ctx); // fallback to current if no prev available
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Evaluate a condition and return a boolean.
 */
export function evalCondition(cond, ctx) {
  if (cond.all) return cond.all.every((c) => evalCondition(c, ctx));
  if (cond.any) return cond.any.some((c) => evalCondition(c, ctx));
  if (cond.not) return !evalCondition(cond.not, ctx);

  const { left, op, right, value } = cond;
  const opFn = OPS[op];
  if (!opFn) throw new Error(`Unknown operator: "${op}" — available: ${Object.keys(OPS).join(", ")}`);

  const a = resolve(left, ctx);
  const b = right !== undefined ? resolve(right, ctx) : value;
  const pa = resolvePrev(left, ctx);
  const pb = right !== undefined ? resolvePrev(right, ctx) : b;

  return opFn(a, b, pa, pb, value);
}

/**
 * Evaluate a condition tree and collect labeled results for display.
 * Returns [{ label, pass, actual, required }]
 */
export function evalVerbose(cond, ctx) {
  const results = [];
  collectResults(cond, ctx, results);
  return results;
}

function collectResults(cond, ctx, out) {
  if (cond.all) { cond.all.forEach((c) => collectResults(c, ctx, out)); return; }
  if (cond.any) { cond.any.forEach((c) => collectResults(c, ctx, out)); return; }
  if (cond.not) { collectResults(cond.not, ctx, out); return; }

  const { left, op, right, value, label } = cond;
  if (!label) return; // unlabeled conditions are not shown

  const pass = evalCondition(cond, ctx);
  const a = resolve(left, ctx);
  const b = right !== undefined ? resolve(right, ctx) : value;

  const actualStr = typeof a === "number" ? a.toFixed(4) : String(a);
  const requiredStr = right !== undefined
    ? `${op} ${typeof b === "number" ? b.toFixed(4) : String(b)}`
    : `${op} ${value}`;

  out.push({ label, pass, actual: actualStr, required: requiredStr });
}

/**
 * Evaluate entry conditions for both long and short.
 * Returns "buy" | "sell" | null, plus verbose results for the matched side.
 */
export function evalEntry(entryDef, ctx) {
  if (entryDef.long) {
    const results = evalVerbose(entryDef.long.when, ctx);
    if (evalCondition(entryDef.long.when, ctx)) return { side: "buy", results };
  }
  if (entryDef.short) {
    const results = evalVerbose(entryDef.short.when, ctx);
    if (evalCondition(entryDef.short.when, ctx)) return { side: "sell", results };
  }
  // Collect results for whichever side is closest to triggering (for display)
  const longResults = entryDef.long ? evalVerbose(entryDef.long.when, ctx) : [];
  const shortResults = entryDef.short ? evalVerbose(entryDef.short.when, ctx) : [];
  const results = longResults.length >= shortResults.length ? longResults : shortResults;
  return { side: null, results };
}
