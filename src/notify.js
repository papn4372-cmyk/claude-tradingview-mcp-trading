/**
 * Notify — optional outbound webhook (Telegram/Discord/Slack-compatible JSON).
 * No-ops silently when NOTIFY_WEBHOOK_URL is unset, so it is safe by default and
 * never blocks or crashes a trading run.
 */

export async function notify(webhookUrl, event, { fetchImpl = fetch } = {}) {
  if (!webhookUrl) return { sent: false, reason: "no webhook configured" };
  try {
    const res = await fetchImpl(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: formatEvent(event), event }),
    });
    return { sent: res.ok, status: res.status };
  } catch (e) {
    // Notification failures must never break trading.
    return { sent: false, reason: e.message };
  }
}

export function formatEvent(event) {
  switch (event.type) {
    case "entry":
      return `🟢 OPEN ${event.side} ${event.symbol} — $${event.sizeUSD} @ ${event.price} (${event.mode})`;
    case "exit":
      return `🔴 CLOSE ${event.side} ${event.symbol} @ ${event.price} — PnL $${event.pnl?.toFixed?.(2)} (${event.reason})`;
    case "circuit_breaker":
      return `⛔ CIRCUIT BREAKER — ${event.reason}`;
    case "error":
      return `⚠️ BOT ERROR — ${event.message}`;
    default:
      return `ℹ️ ${event.type}: ${JSON.stringify(event)}`;
  }
}
