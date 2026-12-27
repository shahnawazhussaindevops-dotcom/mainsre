import { advance } from '@/lib/sim/engine';
import { getStore } from '@/lib/sim/store';
import { clusterLogs } from '@/lib/analysis';
import { ok, handle } from '@/lib/http';
import type { LogLine } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Query params:
//   since=<id>     only lines newer than this id (incremental tail)
//   service=<id>   filter by service id
//   level=ERROR    minimum level (DEBUG < INFO < WARN < ERROR < FATAL)
//   q=<text>       case-insensitive substring
//   limit=<n>      max lines (default 200)
//   patterns=1     also return clustered patterns
const RANK: Record<LogLine['level'], number> = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3, FATAL: 4 };

export async function GET(req: Request) {
  return handle(async () => {
    advance();
    const url = new URL(req.url);
    const since = Number(url.searchParams.get('since') || 0);
    const service = url.searchParams.get('service');
    const level = (url.searchParams.get('level') || '').toUpperCase() as LogLine['level'];
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const limit = Math.min(500, Math.max(10, Number(url.searchParams.get('limit')) || 200));

    let lines = getStore().logs.filter((l) => l.id > since);
    if (service) lines = lines.filter((l) => l.serviceId === service);
    if (RANK[level] !== undefined) lines = lines.filter((l) => RANK[l.level] >= RANK[level]);
    if (q) lines = lines.filter((l) => l.message.toLowerCase().includes(q) || l.service.includes(q));
    const tail = lines.slice(-limit);
    const latest = getStore().logs.at(-1)?.id ?? 0;
    const body: Record<string, unknown> = { lines: tail, latest };
    if (url.searchParams.get('patterns') === '1') body.patterns = clusterLogs(lines.slice(-600));
    return ok(body);
  });
}
