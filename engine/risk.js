/**
 * Risk manager — calculates position size given a sizing rule and portfolio state.
 *
 * Sizing methods supported in strategy.json:
 *
 *   { "type": "pct_portfolio", "value": 1 }
 *     → 1% of PORTFOLIO_VALUE_USD env var
 *
 *   { "type": "fixed_usd", "value": 50 }
 *     → always $50
 *
 *   { "type": "atr_based", "risk_usd": 10, "indicator": "atr14" }
 *     → size such that one ATR move costs exactly risk_usd
 *     → size = (risk_usd / atr_value) * price
 *
 *   { "type": "kelly", "win_rate": 0.55, "avg_rr": 1.5 }
 *     → Kelly fraction: f* = (win_rate * avg_rr - loss_rate) / avg_rr
 *     → capped at 25% of portfolio to avoid overbetting
 */

export function calcTradeSize(riskDef, portfolioValue, ctx = {}) {
  const { sizing, max_size_usd } = riskDef;
  let size;

  switch (sizing.type) {
    case "pct_portfolio":
      size = portfolioValue * (sizing.value / 100);
      break;

    case "fixed_usd":
      size = sizing.value;
      break;

    case "atr_based": {
      const indicator = sizing.indicator ?? "atr14";
      const atrVal = ctx[indicator];
      if (!atrVal || atrVal === 0) {
        throw new Error(
          `atr_based sizing requires indicator "${indicator}" in context — add it to strategy.indicators`,
        );
      }
      const price = ctx.price;
      // Risk exactly risk_usd per ATR move: size = risk_usd / (atr / price)
      size = (sizing.risk_usd / atrVal) * price;
      break;
    }

    case "kelly": {
      const { win_rate, avg_rr } = sizing;
      const loss_rate = 1 - win_rate;
      const kellyFraction = (win_rate * avg_rr - loss_rate) / avg_rr;
      const capped = Math.max(0, Math.min(kellyFraction, 0.25)); // never bet more than 25%
      size = portfolioValue * capped;
      break;
    }

    default:
      throw new Error(
        `Unknown sizing type: "${sizing.type}" — available: pct_portfolio, fixed_usd, atr_based, kelly`,
      );
  }

  if (max_size_usd != null) size = Math.min(size, max_size_usd);
  return Math.max(0, size);
}
