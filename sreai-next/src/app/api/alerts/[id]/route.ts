import { getStore, audit } from '@/lib/sim/store';
import { body, fail, handle, ok, ACTOR } from '@/lib/http';
import type { AlertRule } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  return handle(async () => {
    const rule = getStore().rules.find((r) => r.id === params.id);
    if (!rule) return fail('Rule not found.', 404);
    const b = await body<AlertRule>(req);
    if (b.enabled !== undefined) rule.enabled = Boolean(b.enabled);
    if (b.threshold !== undefined) {
      const t = Number(b.threshold);
      if (!Number.isFinite(t)) return fail('Threshold must be a number.');
      rule.threshold = t;
    }
    if (b.forSamples !== undefined) rule.forSamples = Math.min(30, Math.max(1, Math.round(Number(b.forSamples) || 1)));
    if (b.name !== undefined && String(b.name).trim()) rule.name = String(b.name).trim();
    if (b.severity !== undefined && ['info', 'warning', 'critical'].includes(b.severity)) rule.severity = b.severity;
    audit(ACTOR, 'alert.update', rule.name, `enabled=${rule.enabled} threshold=${rule.threshold}`);
    return ok(rule);
  });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const s = getStore();
  const before = s.rules.length;
  s.rules = s.rules.filter((r) => r.id !== params.id);
  if (s.rules.length === before) return fail('Rule not found.', 404);
  audit(ACTOR, 'alert.delete', params.id);
  return ok({ ok: true });
}
