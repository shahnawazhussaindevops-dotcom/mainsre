import { instantQuery, prometheusHealth } from '@/lib/prometheus';
import { handle, ok, fail } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// GET ?query=<promql>  → instant query (live when PROMETHEUS_URL is set, demo otherwise)
// GET ?health=1        → connectivity check
export async function GET(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    if (url.searchParams.get('health')) return ok(await prometheusHealth());
    const query = (url.searchParams.get('query') || '').trim();
    if (!query) return fail('query is required.');
    if (query.length > 500) return fail('query is too long.');
    return ok(await instantQuery(query));
  });
}
