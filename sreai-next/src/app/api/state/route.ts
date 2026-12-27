import { buildSnapshot } from '@/lib/snapshot';
import { handle, ok } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return handle(async () => ok(await buildSnapshot()));
}
