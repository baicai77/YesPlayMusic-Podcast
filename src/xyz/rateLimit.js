const fallbackMs = 30000;
const maxCooldownMs = 300000;

function retryDeadline(value, now = Date.now()) {
  if (typeof value !== 'string') return now + fallbackMs;
  const text = value.trim();
  if (/^\d+$/.test(text)) {
    const delayMs = Number(text) * 1000;
    if (!Number.isFinite(delayMs)) return now + fallbackMs;
    return now + Math.min(delayMs, maxCooldownMs);
  }
  const date = Date.parse(text);
  if (!Number.isFinite(date)) return now + fallbackMs;
  return Math.min(Math.max(now, date), now + maxCooldownMs);
}

function retrySeconds(deadline, now = Date.now()) {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

module.exports = { retryDeadline, retrySeconds, maxCooldownMs };
