import { addHttpProbe } from '@/lib/probes';
import { body, handle, ok } from '@/lib/http';
import { getStore } from '@/lib/sim/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return ok(getStore().probes.map((p) => ({ ...p, results: p.results.slice(-60) })));
}

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ name: string; url: string; method: 'GET' | 'HEAD'; expectStatus: number; timeoutMs: number; intervalSec: number }>(req);
    const probe = addHttpProbe({
      name: String(b.name ?? ''),
      url: String(b.url ?? ''),
      method: b.method,
      expectStatus: Number(b.expectStatus) || 200,
      timeoutMs: Number(b.timeoutMs) || 5000,
      intervalSec: Number(b.intervalSec) || 30,
    });
    return ok(probe, 201);
  });
}
