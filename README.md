# Claude + TradingView MCP — Automated Trading

> **New to this?** Watch the previous video first — it sets up the TradingView MCP connection this builds on.

[![How To Connect Claude to TradingView (Insanely Cool)](https://img.youtube.com/vi/vIX6ztULs4U/maxresdefault.jpg)](https://youtu.be/vIX6ztULs4U)

[![Claude Code + TradingView Now Actually Executes Real Trades](https://img.youtube.com/vi/aDWJ6lLemJU/maxresdefault.jpg)](https://www.youtube.com/watch?v=aDWJ6lLemJU)

---

## What This Does

1. **Claude connected to your exchange** — reads market data, checks your strategy, and executes trades on BitGet
2. **A strategy-driven safety check** — every threshold the bot enforces comes from your `rules.json`; change it there and the check changes with it
3. **A complete trade lifecycle** — it opens *and* closes positions: stop-loss, take-profit, and a mean-reversion exit, all from your rules
4. **Risk guardrails + circuit breaker** — daily trade cap, max trade size, and an automatic halt on a bad day (daily loss limit / consecutive losses)
5. **24/7 cloud execution** — deploy to Railway and it runs on a schedule, even when your laptop is closed
6. **Backtesting** — validate a strategy on historical candles before risking a cent
7. **Automatic tax accounting** — every open and close logged to `trades.csv` with realized PnL, ready for your accountant
8. **Free** — no email, no course, no upsell. Everything is in this repo.

---

## The One-Shot Prompt

> **This is the thing you paste.** Open Claude Code in this directory, paste the entire contents of [`prompts/02-one-shot-trade.md`](prompts/02-one-shot-trade.md), and Claude will walk you through the rest.

Here's what the bot does on each run:

| Step | What happens |
|------|-----------------|
| 1 | Loads your `rules.json` — the strategy and risk source of truth |
| 2 | Fetches candles for every symbol in your `watchlist` (in parallel) |
| 3 | Calculates EMA, VWAP, and a fast RSI from raw candle data |
| 4 | Evaluates market bias (bullish / bearish / neutral) and **direction** |
| 5 | If a position is open — checks the exit rules and closes if triggered |
| 6 | If flat — runs the safety check and risk gates, then opens long **or** short |
| 7 | Logs the fill to `trades.csv` (with realized PnL on closes) and the full decision to `safety-check-log.json` |
| 8 | Writes `health.json` so a silent failure is always visible |

If any entry condition fails, no trade happens — the bot tells you exactly which condition failed and the value it saw. Short signals are only taken on `TRADE_MODE=futures`; on spot they're skipped (you can't hold a short on spot).

---

## Getting Started

### Paste the one-shot prompt into Claude Code

Copy the entire contents of [`prompts/02-one-shot-trade.md`](prompts/02-one-shot-trade.md) and paste it into your Claude Code terminal. Claude clones the repo, walks you through connecting BitGet, sets your preferences, optionally builds a strategy from a YouTube channel, backtests it, deploys to Railway, and runs the bot. Every step is interactive.

---

## Running It Manually

```bash
node bot.js                # run once (paper trading by default)
node bot.js --backtest     # backtest the strategy on historical candles
node bot.js --tax-summary  # print realized PnL, fees, and win rate
node bot.js --check        # validate that config + docs are coherent
npm test                   # run the unit + integration test suite
```

### Prerequisites

- **Node.js 18+** — check with `node --version`. No dependencies to install; the bot is zero-dependency.
- **A BitGet account** — [sign up here](https://bonus.bitget.com/LewisJackson) for a $1,000 bonus on your first deposit
- **TradingView MCP** (optional, for local use) — built in the [first video](https://youtu.be/vIX6ztULs4U)

### Add your API credentials

```bash
cp .env.example .env
```

Then fill in your keys. See the per-exchange guides:

| Exchange | Guide |
|----------|-------|
| BitGet *(used in the video)* | [docs/exchanges/bitget.md](docs/exchanges/bitget.md) |
| Binance | [docs/exchanges/binance.md](docs/exchanges/binance.md) |
| Bybit | [docs/exchanges/bybit.md](docs/exchanges/bybit.md) |
| OKX | [docs/exchanges/okx.md](docs/exchanges/okx.md) |
| Coinbase Advanced | [docs/exchanges/coinbase.md](docs/exchanges/coinbase.md) |
| Kraken | [docs/exchanges/kraken.md](docs/exchanges/kraken.md) |
| KuCoin | [docs/exchanges/kucoin.md](docs/exchanges/kucoin.md) |
| Gate.io | [docs/exchanges/gateio.md](docs/exchanges/gateio.md) |
| MEXC | [docs/exchanges/mexc.md](docs/exchanges/mexc.md) |
| Bitfinex | [docs/exchanges/bitfinex.md](docs/exchanges/bitfinex.md) |

Two rules that apply to every exchange — **withdrawals OFF, IP whitelist ON**.

> **Note:** order execution currently targets BitGet's API. The other exchanges are supported for API-key setup and market data; add your exchange's `placeOrder` mapping in `src/exchange.js` to execute there.

---

## Your Strategy Lives in `rules.json`

`rules.json` is the single source of truth. The `signals` and `risk` blocks are the live knobs — the safety check, exit logic, and circuit breaker all read them:

```json
"signals": {
  "ema_period": 8,
  "rsi_period": 3,
  "rsi_long_threshold": 30,
  "rsi_short_threshold": 70,
  "rsi_exit_level": 50,
  "max_dist_from_vwap_pct": 1.5
},
"risk": {
  "risk_per_trade_pct": 1,
  "stop_loss_pct": 0.3,
  "take_profit_pct": 0.6,
  "circuit_breaker": { "max_daily_loss_pct": 3, "max_consecutive_losses": 4 }
}
```

The example is a **VWAP + RSI + EMA pullback strategy** (attributed in `rules.json`), tuned for the default **4H** timeframe. Edit a threshold and re-run `node bot.js --backtest` to see the effect immediately.

### Build one from a YouTube trader

1. Go to [Apify](https://apify.com?fpr=3ly3yd) and search the actor store for **YouTube Transcript Scraper**
2. Paste the transcripts into the prompt in [`prompts/01-extract-strategy.md`](prompts/01-extract-strategy.md)
3. Run that prompt in Claude Code — it generates a `rules.json` (including the `signals` and `risk` blocks) tailored to that trader

---

## Deploy to Railway (24/7 in the Cloud)

> Cloud mode pulls candle data directly from Binance's free market API — no TradingView Desktop needed. The strategy logic and safety check are identical.

```bash
npm install -g @railway/cli
railway login
railway init
railway up
```

Set your variables in Railway → Variables (everything from `.env.example`). Keep the cron schedule **coherent with your timeframe** — `node bot.js --check` will warn you if they drift:

| Timeframe | Cron | Meaning |
|-----------|------|---------|
| 4H (default) | `0 */4 * * *` | Every 4 hours |
| 1H | `0 * * * *` | Every hour |
| 1D | `0 9 * * *` | Once a day at 9am UTC |

`restartPolicyType: ON_FAILURE` in `railway.json` retries a genuinely failed run — the bot exits non-zero only when the whole run fails, so a correct "no trade this cycle" is never mistaken for an error.

### Start in paper mode

`PAPER_TRADING=true` (the default) simulates and logs every decision but places no real orders. Watch a few days of paper trades you agree with, then set it to `false`.

---

## Files

| File | What it does |
|------|-------------|
| `bot.js` | Orchestrator — the run loop (fetch → manage/enter → log → heartbeat) |
| `rules.json` | Your strategy + risk — the source of truth the bot reads |
| `src/indicators.js` | EMA, RSI, VWAP, MACD, ATR (pure, unit-tested) |
| `src/strategy.js` | Bias, entry direction, and exit evaluation |
| `src/risk.js` | Trade caps, position sizing, circuit breaker |
| `src/exchange.js` | BitGet execution (buy/sell) + paper simulation |
| `src/positions.js` | Open-position state and closed-trade history |
| `src/backtest.js` | Historical walk-forward backtest |
| `scripts/check.js` | Config/doc coherence checks (`npm run check`) |
| `.env` | Your credentials (gitignored — never commits) |
| `trades.csv` | Tax-ready record — open, close, realized PnL |
| `safety-check-log.json` | Full decision audit trail (gitignored) |
| `health.json` | Last-run heartbeat for monitoring (gitignored) |

---

## Tax Accounting

Every open and close is written to `trades.csv`:

| Column | Description |
|--------|-------------|
| Date / Time (UTC) | When the fill happened |
| Exchange / Symbol | Where and what |
| Action | OPEN / CLOSE / BLOCKED |
| Side | Long / Short |
| Quantity / Price / Total USD | The fill |
| Fee (est.) | Estimated exchange fee (0.1%) |
| **Realized PnL** | Profit/loss on a close — the number that matters at tax time |
| Order ID / Mode / Notes | Reference, Paper/Live, and why |

```bash
node bot.js --tax-summary
```

---

## Safety

The safety check is **not fixed** — it is parameterised entirely by your `rules.json`. Change `rsi_long_threshold` or `max_dist_from_vwap_pct` and the check that runs before every trade changes with it. This is verified by the test suite (`test/strategy.test.js`).

Guardrails that apply regardless of strategy:

- **Position sizing** — `risk_per_trade_pct` of your portfolio, hard-capped by `MAX_TRADE_SIZE_USD`
- **Daily trade cap** — `MAX_TRADES_PER_DAY`
- **Circuit breaker** — trading halts for the day if realized losses exceed `max_daily_loss_pct`, or after `max_consecutive_losses` losing trades in a row
- **Spot short protection** — a short signal on a spot account is skipped, never turned into a buy
- **Run lock** — overlapping runs can't double-trade
- **Every decision logged** to `safety-check-log.json` with exact indicator values

**This is not financial advice.** Build your strategy properly. Run the backtest. Paper trade before going live. Never put in more than you can afford to lose.

---

## Resources

- [First video — Connect Claude to TradingView](https://youtu.be/vIX6ztULs4U)
- [TradingView MCP repo (first video)](https://github.com/jackson-video-resources/tradingview-mcp-jackson)
- [Apify](https://apify.com?fpr=3ly3yd) — search the actor store for "YouTube Transcript Scraper"
- [BitGet — $1,000 bonus on first deposit](https://bonus.bitget.com/LewisJackson)
