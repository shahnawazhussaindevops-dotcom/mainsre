// Uptime probes. "http" probes are REAL: the server performs the request.
// "demo" probes mirror the simulated service health.
import type { Probe, ProbeResult } from '@/lib/types';
import { getStore, createIncident, setIncidentStatus, nextId, audit } from '@/lib/sim/store';
import { isSafeProbeUrl } from '@/lib/pure';
export { isSafeProbeUrl };

const MAX_RESULTS = 120;
const FAIL_THRESHOLD = 3;

/** Records one probe result, opening/closing incidents on consecutive-failure transitions. */
export function recordProbeResult(probe: Probe, result: ProbeResult): void {
  const s = getStore();
  probe.results.push(result);
  if (probe.results.length > MAX_RESULTS) probe.results.splice(0, probe.results.length - MAX_RESULTS);
  probe.lastCheckedAt = result.ts;
  probe.consecutiveFailures = result.ok ? 0 : probe.consecutiveFailures + 1;

  const tag = `probe:${probe.id}`;
  const open = s.incidents.find(
    (i) => i.tags.includes(tag) && !['resolved', 'mitigated'].includes(i.status),
  );
  if (!result.ok && probe.consecutiveFailures >= FAIL_THRESHOLD && !open) {
    createIncident({
      title: `${probe.name} is failing`,
      severity: 'critical',
      serviceId: probe.serviceId,
      source: 'probe',
      description: `${probe.consecutiveFailures} consecutive failed checks on ${probe.url}. Last error: ${result.error ?? `HTTP ${result.status}`}.`,
      tags: [tag, 'uptime'],
    });
  } else if (result.ok && open && probe.consecutiveFailures === 0) {
    setIncidentStatus(open, 'mitigated', 'Probe recovered — auto-mitigated', 'system');
  }
}

/** Performs a real HTTP check with a hard timeout. Never throws. */
export async function checkHttpProbe(probe: Probe): Promise<ProbeResult> {
  const started = Date.now();
  try {
    const res = await fetch(probe.url, {
      method: probe.method,
      redirect: 'manual',
      cache: 'no-store',
      headers: { 'user-agent': 'SREAI-probe/1.0' },
      signal: AbortSignal.timeout(probe.timeoutMs),
    });
    const latencyMs = Date.now() - started;
    const ok = res.status === probe.expectStatus || (probe.expectStatus === 200 && res.status >= 200 && res.status < 400);
    return { ts: Date.now(), ok, status: res.status, latencyMs, error: ok ? undefined : `expected ${probe.expectStatus}, got ${res.status}` };
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    const reason = err.name === 'TimeoutError' ? `timed out after ${probe.timeoutMs} ms` : err.cause?.code || err.message;
    return { ts: Date.now(), ok: false, status: null, latencyMs: Date.now() - started, error: reason };
  }
}

/** Runs every real probe that is due. Called by a background loop. */
export async function runDueProbes(): Promise<void> {
  const s = getStore();
  const now = Date.now();
  const due = s.probes.filter(
    (p) => p.source === 'http' && p.enabled && (p.lastCheckedAt === null || now - p.lastCheckedAt >= p.intervalSec * 1000),
  );
  await Promise.all(
    due.map(async (p) => {
      // Mark as checked before awaiting so overlapping ticks do not double-probe.
      p.lastCheckedAt = now;
      const result = await checkHttpProbe(p);
      recordProbeResult(p, result);
    }),
  );
}

export function uptimePct(results: ProbeResult[]): number | null {
  if (!results.length) return null;
  const ok = results.filter((r) => r.ok).length;
  return Math.round((ok / results.length) * 10000) / 100;
}

export function startProbeLoop(): void {
  const s = getStore();
  if (s.probeLoopStarted) return;
  s.probeLoopStarted = true;
  const timer = setInterval(() => {
    runDueProbes().catch(() => undefined);
  }, 2000);
  (timer as unknown as { unref?: () => void }).unref?.();
}

export function addHttpProbe(input: {
  name: string;
  url: string;
  method?: 'GET' | 'HEAD';
  expectStatus?: number;
  timeoutMs?: number;
  intervalSec?: number;
}, actor = 'user'): Probe {
  const s = getStore();
  const check = isSafeProbeUrl(input.url);
  if (!check.ok) throw new Error(check.error);
  const probe: Probe = {
    id: nextId('probe-'),
    name: input.name.trim() || new URL(input.url).host,
    url: input.url.trim(),
    source: 'http',
    serviceId: null,
    method: input.method === 'HEAD' ? 'HEAD' : 'GET',
    expectStatus: input.expectStatus && input.expectStatus >= 100 ? input.expectStatus : 200,
    timeoutMs: Math.min(15000, Math.max(500, input.timeoutMs ?? 5000)),
    intervalSec: Math.min(300, Math.max(10, input.intervalSec ?? 30)),
    enabled: true,
    createdAt: Date.now(),
    lastCheckedAt: null,
    consecutiveFailures: 0,
    results: [],
  };
  s.probes.push(probe);
  audit(actor, 'probe.create', probe.name, probe.url);
  return probe;
}
