import { getStore, audit } from '@/lib/sim/store';
import { body, fail, handle, ok, ACTOR } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  return handle(async () => {
    const probe = getStore().probes.find((p) => p.id === params.id);
    if (!probe) return fail('Probe not found.', 404);
    const b = await body<{ enabled: boolean }>(req);
    if (b.enabled !== undefined) probe.enabled = Boolean(b.enabled);
    audit(ACTOR, 'probe.toggle', probe.name, `enabled=${probe.enabled}`);
    return ok(probe);
  });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const s = getStore();
  const probe = s.probes.find((p) => p.id === params.id);
  if (!probe) return fail('Probe not found.', 404);
  if (probe.source === 'demo') return fail('Demo probes mirror simulated services and cannot be removed.');
  s.probes = s.probes.filter((p) => p.id !== params.id);
  audit(ACTOR, 'probe.delete', probe.name);
  return ok({ ok: true });
}
