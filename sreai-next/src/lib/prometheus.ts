// Real Prometheus HTTP API adapter. Enabled by PROMETHEUS_URL.
// Docs: https://prometheus.io/docs/prometheus/latest/querying/api/

export function prometheusUrl(): string {
  return (process.env.PROMETHEUS_URL || '').trim().replace(/\/+$/, '');
}

export interface PromSample {
  metric: Record<string, string>;
  value: [number, string];
}

export interface PromResult {
  ok: boolean;
  mode: 'live' | 'demo';
  query: string;
  resultType?: string;
  samples: PromSample[];
  error?: string;
}

/** Instant query. Falls back to a clearly-labelled demo answer when not configured. */
export async function instantQuery(query: string): Promise<PromResult> {
  const base = prometheusUrl();
  if (!base) return demoAnswer(query);
  try {
    const res = await fetch(`${base}/api/v1/query?query=${encodeURIComponent(query)}`, {
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    });
    const body = (await res.json()) as {
      status: string;
      error?: string;
      data?: { resultType: string; result: PromSample[] | { metric: Record<string, string>; value: [number, string] } };
    };
    if (!res.ok || body.status !== 'success' || !body.data) {
      return { ok: false, mode: 'live', query, samples: [], error: body.error || `HTTP ${res.status}` };
    }
    const raw = body.data.result;
    const samples = Array.isArray(raw) ? raw : [raw];
    return { ok: true, mode: 'live', query, resultType: body.data.resultType, samples };
  } catch (e) {
    return { ok: false, mode: 'live', query, samples: [], error: `Prometheus unreachable: ${(e as Error).message}` };
  }
}

/** Connectivity check against /-/healthy. */
export async function prometheusHealth(): Promise<{ configured: boolean; reachable: boolean; error?: string }> {
  const base = prometheusUrl();
  if (!base) return { configured: false, reachable: false };
  try {
    const res = await fetch(`${base}/-/healthy`, { signal: AbortSignal.timeout(4000), cache: 'no-store' });
    return { configured: true, reachable: res.ok, error: res.ok ? undefined : `HTTP ${res.status}` };
  } catch (e) {
    return { configured: true, reachable: false, error: (e as Error).message };
  }
}

// Demo answers are generated from the simulation so the PromQL panel still
// returns meaningful data without a Prometheus server. They are labelled "demo".
import { getStore } from '@/lib/sim/store';

function demoAnswer(query: string): PromResult {
  const q = query.toLowerCase();
  const s = getStore();
  const now = Date.now() / 1000;
  const pick = (fn: (svc: (typeof s.services)[number]) => number, job = 'sreai-demo'): PromSample[] =>
    s.services.map((svc) => ({ metric: { service: svc.name, job, instance: `${svc.id}:9100` }, value: [now, fn(svc).toFixed(3)] }));

  let samples: PromSample[] = [];
  if (/error|5xx/.test(q)) samples = pick((v) => v.errorRate);
  else if (/latency|histogram|duration|p95/.test(q)) samples = pick((v) => v.latency);
  else if (/rps|requests|rate\(/.test(q)) samples = pick((v) => v.rps);
  else if (/cpu/.test(q)) samples = pick((v) => v.cpu);
  else if (/mem/.test(q)) samples = pick((v) => v.mem);
  else if (/^\s*up\b|\bup\{?/.test(q)) samples = pick((v) => (v.readyPods > 0 ? 1 : 0));
  else samples = [];
  return { ok: true, mode: 'demo', query, resultType: 'vector', samples };
}
