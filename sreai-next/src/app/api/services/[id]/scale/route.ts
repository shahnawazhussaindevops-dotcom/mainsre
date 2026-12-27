import { scaleService } from '@/lib/sim/engine';
import { body, fail, handle, ok, ACTOR } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  return handle(async () => {
    const b = await body<{ replicas: number }>(req);
    const replicas = Number(b.replicas);
    if (!Number.isFinite(replicas)) return fail('replicas must be a number.');
    return ok({ replicas: scaleService(params.id, replicas, ACTOR) });
  });
}
