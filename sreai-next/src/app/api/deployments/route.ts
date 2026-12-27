import { getStore } from '@/lib/sim/store';
import { startDeployment } from '@/lib/sim/engine';
import { body, fail, handle, ok, ACTOR } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return ok(getStore().deployments);
}

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ serviceId: string; version: string; reason: string }>(req);
    if (!b.serviceId) return fail('serviceId is required.');
    const version = b.version && /^v?\d+\.\d+\.\d+$/.test(String(b.version).trim()) ? String(b.version).trim() : undefined;
    if (b.version && !version) return fail('Version must look like v1.2.3.');
    const dep = startDeployment(String(b.serviceId), version, ACTOR, String(b.reason ?? '').slice(0, 200));
    return ok(dep, 201);
  });
}
