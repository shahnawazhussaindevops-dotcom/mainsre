import { rollbackDeployment } from '@/lib/sim/engine';
import { handle, ok, ACTOR } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  return handle(async () => ok(rollbackDeployment(params.id, ACTOR), 201));
}
