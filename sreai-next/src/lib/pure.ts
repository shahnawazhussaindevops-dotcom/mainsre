// Pure helpers with no runtime dependencies, so they can be unit-tested directly.
export function isSafeProbeUrl(raw: string): { ok: boolean; error?: string } {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, error: 'URL is not valid.' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'Only http(s) URLs can be probed.' };
  return { ok: true };
}

/** Least-squares slope (units per minute) and projected minutes until `limit`. */
export function linearForecast(points: { t: number; v: number }[], limit = 100): { slopePerMin: number; minutesToFull: number | null; current: number } {
  const current = points.length ? points[points.length - 1].v : 0;
  if (points.length < 5) return { slopePerMin: 0, minutesToFull: null, current };
  const t0 = points[0].t;
  const xs = points.map((p) => (p.t - t0) / 60000);
  const ys = points.map((p) => p.v);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  const slope = den === 0 ? 0 : num / den;
  const minutesToFull = slope > 0.05 && current < limit ? Math.max(0, (limit - current) / slope) : null;
  return { slopePerMin: Math.round(slope * 100) / 100, minutesToFull: minutesToFull === null ? null : Math.round(minutesToFull), current };
}

/** Collapses variable tokens (numbers, hex ids, UUIDs, paths) to cluster similar lines. */
export function normalizeLogLine(msg: string): string {
  return msg
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '<uuid>')
    .replace(/\b[0-9a-f]{12,}\b/gi, '<hex>')
    .replace(/\/[\w./:-]+/g, '<path>')
    .replace(/\b\d+(\.\d+)?(ms|s|GiB|MiB|KB|MB|%)?\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim();
}

