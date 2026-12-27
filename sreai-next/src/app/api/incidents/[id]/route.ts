import { getStore, setIncidentStatus, audit } from '@/lib/sim/store';
import { body, fail, handle, ok, ACTOR } from '@/lib/http';
import type { IncidentStatus, Severity } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const STATUSES: IncidentStatus[] = ['open', 'acknowledged', 'investigating', 'mitigated', 'resolved'];
const SEVERITIES: Severity[] = ['info', 'warning', 'critical'];

function find(id: string) {
  return getStore().incidents.find((i) => i.id === id);
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const inc = find(params.id);
  return inc ? ok(inc) : fail('Incident not found.', 404);
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  return handle(async () => {
    const inc = find(params.id);
    if (!inc) return fail('Incident not found.', 404);
    const b = await body<{ status: IncidentStatus; severity: Severity; assignee: string | null; note: string }>(req);

    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) return fail('Invalid status.');
      if (b.status !== inc.status) setIncidentStatus(inc, b.status, '', ACTOR);
    }
    if (b.severity !== undefined) {
      if (!SEVERITIES.includes(b.severity)) return fail('Invalid severity.');
      if (b.severity !== inc.severity) {
        inc.timeline.push({ ts: Date.now(), action: 'severity', note: `Severity ${inc.severity} → ${b.severity}`, actor: ACTOR });
        inc.severity = b.severity;
      }
    }
    if (b.assignee !== undefined) {
      const assignee = b.assignee ? String(b.assignee).trim().slice(0, 60) : null;
      inc.assignee = assignee;
      inc.timeline.push({ ts: Date.now(), action: 'assign', note: assignee ? `Assigned to ${assignee}` : 'Unassigned', actor: ACTOR });
    }
    if (b.note && String(b.note).trim()) {
      inc.timeline.push({ ts: Date.now(), action: 'note', note: String(b.note).trim().slice(0, 1000), actor: ACTOR });
    }
    inc.updatedAt = Date.now();
    audit(ACTOR, 'incident.update', inc.title, Object.keys(b).join(','));
    return ok(inc);
  });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const s = getStore();
  const before = s.incidents.length;
  s.incidents = s.incidents.filter((i) => i.id !== params.id);
  if (s.incidents.length === before) return fail('Incident not found.', 404);
  audit(ACTOR, 'incident.delete', params.id);
  return ok({ ok: true });
}
