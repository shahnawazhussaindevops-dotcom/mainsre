import { getStore, audit } from '@/lib/sim/store';
import { checkHttpProbe, recordProbeResult } from '@/lib/probes';
import { fail, handle, ok, ACTOR } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// "Run now": performs one REAL check immediately (demo probes are re-sampled from the simulation).
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  return handle(async () => {
    const s = getStore();
    const probe = s.probes.find((p) => p.id === params.id);
    if (!probe) return fail('Probe not found.', 404);
    if (probe.source === 'demo') {
      const svc = s.services.find((x) => x.id === probe.serviceId);
      const up = svc ? svc.health !== 'down' : false;
      recordProbeResult(probe, { ts: Date.now(), ok: up, status: up ? 200 : 503, latencyMs: Math.round(svc?.latency ?? 0), error: up ? undefined : 'simulated upstream failure' });
    } else {
      probe.lastCheckedAt = Date.now();
      recordProbeResult(probe, await checkHttpProbe(probe));
    }
    audit(ACTOR, 'probe.run', probe.name);
    return ok(probe);
  });
}
