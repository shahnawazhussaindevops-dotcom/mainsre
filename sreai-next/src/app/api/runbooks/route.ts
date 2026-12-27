import { allRunbooks, addCustomRunbook } from '@/lib/runbooks';
import { body, handle, ok, ACTOR } from '@/lib/http';
import type { Runbook } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return ok(allRunbooks());
}

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ name: string; description: string; severity: Runbook['severity']; steps: { title?: string; command: string }[] }>(req);
    return ok(addCustomRunbook({ name: b.name ?? '', description: b.description, severity: b.severity, steps: b.steps ?? [] }, ACTOR), 201);
  });
}
