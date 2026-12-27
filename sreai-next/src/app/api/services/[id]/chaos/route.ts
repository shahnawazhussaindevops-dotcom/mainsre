import { injectFault, clearFaults } from '@/lib/sim/engine';
import { body, handle, ok, ACTOR } from '@/lib/http';
import type { FaultType } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// POST injects a demo fault (chaos drill). DELETE clears all faults on the service.
export async function POST(req: Request, { params }: { params: { id: string } }) {
  return handle(async () => {
    const b = await body<{ type: FaultType }>(req);
    const fault = injectFault(params.id, b.type as FaultType, ACTOR);
    return ok(fault, 201);
  });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  return handle(async () => ok({ cleared: clearFaults(params.id) }));
}
