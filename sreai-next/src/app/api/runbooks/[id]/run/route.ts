import { startExecution } from '@/lib/runbooks';
import { body, handle, ok, ACTOR } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  return handle(async () => {
    const b = await body<{ serviceId: string | null }>(req);
    return ok(startExecution(params.id, b.serviceId || null, ACTOR), 202);
  });
}
