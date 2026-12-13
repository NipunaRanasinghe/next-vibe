export function parseRetryAfterMs(
  headers: Headers,
  now: number = Date.now(),
): number | null {
  const raw = headers.get("retry-after")?.trim();
  if (!raw) {
    return null;
  }
  if (/^\d+$/.test(raw)) {
    return Number(raw) * 1000;
  }
  const date = /^[a-z]{3}, /i.test(raw) ? Date.parse(raw) : Number.NaN;
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}
