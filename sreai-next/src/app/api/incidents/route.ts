import { getStore, createIncident, audit } from '@/lib/sim/store';
import { body, fail, handle, ok, ACTOR } from '@/lib/http';
import type { Incident, Severity } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SEVERITIES: Severity[] = ['info', 'warning', 'critical'];

export async function GET(req: Request) {
  const url = new URL(req.url);
  const status = url.searchParams.get('status');
  const severity = url.searchParams.get('severity');
  const q = (url.searchParams.get('q') || '').toLowerCase();
  let list: Incident[] = [...getStore().incidents];
  if (status) list = list.filter((i) => i.status === status);
  if (severity) list = list.filter((i) => i.severity === severity);
  if (q) list = list.filter((i) => `${i.title} ${i.serviceName} ${i.tags.join(' ')}`.toLowerCase().includes(q));
  return ok(list);
}

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ title: string; severity: Severity; serviceId: string; description: string; tags: string[] }>(req);
    const title = String(b.title ?? '').trim();
    if (!title) return fail('Title is required.');
    const severity = SEVERITIES.includes(b.severity as Severity) ? (b.severity as Severity) : 'warning';
    const tags = Array.isArray(b.tags) ? b.tags.map(String).filter(Boolean).slice(0, 8) : [];
    const incident = createIncident({
      title,
      severity,
      serviceId: b.serviceId || null,
      source: 'manual',
      description: String(b.description ?? ''),
      tags,
      actor: ACTOR,
    });
    return ok(incident, 201);
  });
}

export async function DELETE() {
  // Bulk clear of resolved incidents (used by the Incidents page "Clear resolved" action).
  return handle(async () => {
    const s = getStore();
    const before = s.incidents.length;
    s.incidents = s.incidents.filter((i) => i.status !== 'resolved');
    const removed = before - s.incidents.length;
    audit(ACTOR, 'incident.clear_resolved', 'incidents', `${removed} removed`);
    return ok({ removed });
  });
}
