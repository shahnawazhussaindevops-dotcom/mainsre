import { answer } from '@/lib/ai';
import { body, handle, ok } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ message: string }>(req);
    const message = String(b.message ?? '').slice(0, 1000);
    return ok(await answer(message));
  });
}
