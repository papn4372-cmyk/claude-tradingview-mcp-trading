/**
 * Run lock — prevents overlapping runs (a cron double-fire, or a slow run still
 * going when the next fires) from double-trading. Stale locks past `staleMs` are
 * reclaimed so a crashed run can't wedge the bot forever.
 */

import { readFileSync, writeFileSync, existsSync, rmSync } from "fs";

const LOCK_FILE = ".bot.lock";

export function acquireLock(path = LOCK_FILE, staleMs = 10 * 60 * 1000, now = Date.now()) {
  if (existsSync(path)) {
    try {
      const held = JSON.parse(readFileSync(path, "utf8"));
      if (now - held.at < staleMs) {
        return { acquired: false, heldBy: held };
      }
    } catch {
      // corrupt lock — treat as stale
    }
  }
  writeFileSync(path, JSON.stringify({ pid: process.pid, at: now }));
  return { acquired: true };
}

export function releaseLock(path = LOCK_FILE) {
  try {
    if (existsSync(path)) rmSync(path);
  } catch {
    /* best effort */
  }
}

export { LOCK_FILE };
