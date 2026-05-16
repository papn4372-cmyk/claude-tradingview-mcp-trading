/**
 * Hermes AI Agent — local LLM analysis via Ollama
 *
 * Runs NousResearch Hermes 3 (or any Ollama model) on your PC for free.
 * No API key. No cost. Provides natural-language trade commentary on top
 * of the existing indicator-based safety check.
 *
 * Setup: https://ollama.com → install → `ollama pull hermes3`
 */

const OLLAMA_HOST = process.env.OLLAMA_HOST || "http://localhost:11434";
const HERMES_MODEL = process.env.HERMES_MODEL || "hermes3";

/**
 * Check if Ollama is running and the model is available.
 * Returns true/false — caller decides whether to proceed or skip silently.
 */
export async function isHermesAvailable() {
  try {
    const res = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return false;
    const data = await res.json();
    const models = (data.models || []).map((m) => m.name);
    return models.some((m) => m.startsWith(HERMES_MODEL.split(":")[0]));
  } catch {
    return false;
  }
}

/**
 * Ask Hermes to analyse the current market context and trade decision.
 *
 * @param {Object} ctx  - market snapshot and decision data
 * @returns {string}    - Hermes's analysis (plain text)
 */
export async function askHermes(ctx) {
  const {
    symbol,
    timeframe,
    price,
    ema8,
    vwap,
    rsi3,
    bias,
    allPass,
    failedConditions,
    tradeSize,
    paperTrading,
  } = ctx;

  const decisionLine = allPass
    ? `All conditions passed. ${paperTrading ? "Paper trade" : "Live order"} of $${tradeSize.toFixed(2)} would be placed.`
    : `Trade BLOCKED. Failed conditions: ${failedConditions.join("; ")}.`;

  const prompt = `You are Hermes, a concise crypto trading analyst. Analyse this real-time snapshot and explain the trade decision in 3-5 sentences. Focus on what the indicators suggest and whether the decision makes sense. Be direct — no disclaimers.

Symbol: ${symbol} | Timeframe: ${timeframe}
Price: $${price.toFixed(2)}
EMA(8): $${ema8.toFixed(2)} | Price vs EMA: ${price > ema8 ? "ABOVE (bullish)" : "BELOW (bearish)"}
VWAP: $${vwap.toFixed(2)} | Price vs VWAP: ${price > vwap ? "ABOVE (buyers in control)" : "BELOW (sellers in control)"}
RSI(3): ${rsi3.toFixed(2)} | ${rsi3 < 30 ? "Oversold — potential snap-back" : rsi3 > 70 ? "Overbought — potential reversal" : "Neutral zone"}
Market bias: ${bias}
Decision: ${decisionLine}

Your analysis:`;

  const res = await fetch(`${OLLAMA_HOST}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: HERMES_MODEL,
      prompt,
      stream: false,
      options: { temperature: 0.3, num_predict: 200 },
    }),
    signal: AbortSignal.timeout(60000),
  });

  if (!res.ok) throw new Error(`Ollama error: ${res.status}`);
  const data = await res.json();
  return (data.response || "").trim();
}
