import { getStore, audit, nextId } from '@/lib/sim/store';
import { body, fail, handle, ok, ACTOR } from '@/lib/http';
import type { AlertRule, MetricKey, Severity } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const METRICS: MetricKey[] = ['cpu', 'mem', 'latency', 'errorRate', 'restarts', 'rps'];

export async function GET() {
  return ok(getStore().rules);
}

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<AlertRule>(req);
    const name = String(b.name ?? '').trim();
    if (!name) return fail('Rule name is required.');
    if (!METRICS.includes(b.metric as MetricKey)) return fail('Unknown metric.');
    const threshold = Number(b.threshold);
    if (!Number.isFinite(threshold)) return fail('Threshold must be a number.');
    const rule: AlertRule = {
      id: nextId('rule-'),
      name,
      metric: b.metric as MetricKey,
      op: b.op === '<' ? '<' : '>',
      threshold,
      forSamples: Math.min(30, Math.max(1, Math.round(Number(b.forSamples) || 2))),
      severity: (['info', 'warning', 'critical'] as Severity[]).includes(b.severity as Severity) ? (b.severity as Severity) : 'warning',
      enabled: true,
      createdAt: Date.now(),
    };
    getStore().rules.push(rule);
    audit(ACTOR, 'alert.create', rule.name, `${rule.metric} ${rule.op} ${rule.threshold}`);
    return ok(rule, 201);
  });
}
