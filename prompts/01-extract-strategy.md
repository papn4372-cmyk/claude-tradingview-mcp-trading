# Strategy Extraction Prompt

Use this after scraping YouTube transcripts with Apify.
Paste the transcript content below, then run this prompt in Claude Code.

---

I have pasted the transcripts from one or more traders below.

Read through all of the content and extract their trading strategy in structured form.
Answer these questions precisely — do not invent details that aren't in the transcripts:

1. **What indicators do they use?**
   List each one, what settings they use (if mentioned), and what they use it for.

2. **What conditions define a valid entry?**
   What specific things need to be true before they would enter a trade?
   Separate LONG entries from SHORT entries.

3. **What makes them avoid a trade?**
   What red flags do they explicitly mention? What conditions make them stay out?

4. **How do they manage risk?**
   Position sizing, stop loss placement, take profit targets — what do they say?

5. **What timeframes do they use?**
   Higher timeframe for bias, lower timeframe for entry?

Once you have extracted the strategy, format it as a `rules.json` file using this exact structure.

**Important:** the `signals` and `risk` blocks are what the bot actually enforces — the numeric thresholds there drive the safety check, the exit logic, and the circuit breaker. Fill them in from the trader's stated numbers. If a number isn't stated, use the sensible default shown and note the assumption.

```json
{
  "watchlist": ["BTCUSDT"],
  "default_timeframe": "4H",
  "strategy": {
    "name": "[strategy name]",
    "sources": ["[trader name and handle]"],
    "description": "[one-line summary]"
  },
  "indicators": {
    "[indicator_key]": "[what it tells you]"
  },
  "signals": {
    "ema_period": 8,
    "rsi_period": 3,
    "rsi_long_threshold": 30,
    "rsi_short_threshold": 70,
    "rsi_exit_level": 50,
    "max_dist_from_vwap_pct": 1.5
  },
  "bias_criteria": {
    "bullish": ["condition 1", "condition 2"],
    "bearish": ["condition 1", "condition 2"]
  },
  "entry_rules": {
    "long": ["condition 1", "condition 2"],
    "short": ["condition 1", "condition 2"]
  },
  "exit_rules": ["rule 1", "rule 2"],
  "risk": {
    "risk_per_trade_pct": 1,
    "stop_loss_pct": 0.3,
    "take_profit_pct": 0.6,
    "circuit_breaker": { "max_daily_loss_pct": 3, "max_consecutive_losses": 4 }
  },
  "notes": ""
}
```

Save the output as `rules.json` in the current directory, then run `node bot.js --check` to confirm it's valid and coherent, and `node bot.js --backtest` to sanity-check it on historical data before deploying.

---

[PASTE TRANSCRIPT CONTENT BELOW THIS LINE]
