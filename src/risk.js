/**
 * Risk — the guardrail and circuit-breaker layer. Every gate that can stop a
 * trade lives here so the orchestrator asks one question: "am I allowed to open?"
 *
 * This is the "loops watching loops" idea applied safely: not an optimizer that
 * tunes the strategy, but a bounded breaker that halts trading when the day is
 * going badly — the responsible reading of Goodhart's Law.
 */

const DAY = (ts) => new Date(ts).toISOString().slice(0, 10);

export function todaysClosed(state, now = Date.now()) {
  const today = DAY(now);
  return state.closed.filter((c) => c.closedAt && DAY(c.closedAt).startsWith(today));
}

// Count trades opened today from closed history + still-open positions.
export function tradesOpenedToday(state, now = Date.now()) {
  const today = DAY(now);
  const fromClosed = state.closed.filter((c) => c.openedAt && DAY(c.openedAt) === today).length;
  const fromOpen = Object.values(state.open).filter(
    (p) => p.openedAt && DAY(p.openedAt) === today,
  ).length;
  return fromClosed + fromOpen;
}

export function realizedPnlToday(state, now = Date.now()) {
  return todaysClosed(state, now).reduce((sum, c) => sum + (c.pnl || 0), 0);
}

// Consecutive losing trades counting back from the most recent close.
export function consecutiveLosses(state) {
  let n = 0;
  for (let i = state.closed.length - 1; i >= 0; i--) {
    if ((state.closed[i].pnl || 0) < 0) n++;
    else break;
  }
  return n;
}

/**
 * Can we open a new position right now? Returns { allowed, reason }.
 * Order matters: hard caps first, then the circuit breaker.
 */
export function canOpen({ state, config, symbol, now = Date.now() }) {
  const { rules } = config;

  if (state.open[symbol]) {
    return { allowed: false, reason: `already in an open position on ${symbol}` };
  }

  const opened = tradesOpenedToday(state, now);
  if (opened >= config.maxTradesPerDay) {
    return { allowed: false, reason: `daily trade cap reached (${opened}/${config.maxTradesPerDay})` };
  }

  const cb = rules.risk.circuit_breaker;
  const dayPnl = realizedPnlToday(state, now);
  const lossLimit = -(config.portfolioValue * (cb.max_daily_loss_pct / 100));
  if (dayPnl <= lossLimit) {
    return {
      allowed: false,
      reason: `circuit breaker: today's realized PnL ${dayPnl.toFixed(2)} <= limit ${lossLimit.toFixed(2)} (${cb.max_daily_loss_pct}% of portfolio)`,
    };
  }

  const streak = consecutiveLosses(state);
  if (streak >= cb.max_consecutive_losses) {
    return {
      allowed: false,
      reason: `circuit breaker: ${streak} consecutive losses >= limit ${cb.max_consecutive_losses}`,
    };
  }

  return { allowed: true, reason: null };
}

// Position size in USD: min(risk% of portfolio, hard cap). Spot can't short.
export function positionSizeUSD(config) {
  const byRisk = config.portfolioValue * (config.rules.risk.risk_per_trade_pct / 100);
  return Math.min(byRisk, config.maxTradeSizeUSD);
}

// Spot accounts cannot hold a short — enforce it rather than silently buying.
export function directionAllowed(direction, tradeMode) {
  if (direction === "short" && tradeMode === "spot") {
    return { allowed: false, reason: "short signal but TRADE_MODE=spot cannot hold shorts — skipping" };
  }
  return { allowed: true, reason: null };
}
