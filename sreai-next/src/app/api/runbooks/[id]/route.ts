import { getStore, audit } from '@/lib/sim/store';
import { fail, handle, ok, ACTOR } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  return handle(async () => {
    const s = getStore();
    const rb = s.customRunbooks.find((r) => r.id === params.id);
    if (!rb) return fail('Built-in runbooks cannot be deleted, and this runbook was not found.', 400);
    s.customRunbooks = s.customRunbooks.filter((r) => r.id !== params.id);
    audit(ACTOR, 'runbook.delete', rb.name);
    return ok({ ok: true });
  });
}
