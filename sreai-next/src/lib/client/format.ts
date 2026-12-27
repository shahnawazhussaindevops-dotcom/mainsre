// Pure formatting helpers used by client components.
export function ago(ts: number | null | undefined, now = Date.now()): string {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function clock(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour12: false });
}

export function dateTime(ts: number): string {
  return new Date(ts).toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

export function duration(sec: number): string {
  if (sec < 60) return `${Math.round(sec)}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}s`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  return `${Math.floor(sec / 86400)}d ${Math.floor((sec % 86400) / 3600)}h`;
}

export function pct(v: number | null | undefined, digits = 0): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v.toFixed(digits)}%`;
}

export function num(v: number | null | undefined, digits = 0): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(digits);
}

export function compact(v: number): string {
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}

export const HEALTH_COLOR: Record<string, string> = {
  healthy: '#37e39b',
  degraded: '#ffc857',
  down: '#ff5c7c',
};

export function healthPill(h: string): string {
  return h === 'healthy' ? 'pill-green' : h === 'degraded' ? 'pill-amber' : 'pill-red';
}

export function severityPill(s: string): string {
  return s === 'critical' ? 'pill-red' : s === 'warning' ? 'pill-amber' : 'pill-cyan';
}

export function statusPill(s: string): string {
  switch (s) {
    case 'open': return 'pill-red';
    case 'acknowledged': return 'pill-amber';
    case 'investigating': return 'pill-violet';
    case 'mitigated': return 'pill-cyan';
    case 'resolved': return 'pill-green';
    default: return 'pill-mute';
  }
}

export function levelClass(level: string): string {
  switch (level) {
    case 'FATAL': return 'text-neon-pink';
    case 'ERROR': return 'text-neon-red';
    case 'WARN': return 'text-neon-amber';
    case 'DEBUG': return 'text-mist-400';
    default: return 'text-mist-300';
  }
}
