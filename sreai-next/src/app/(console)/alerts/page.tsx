'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { Empty, PageHeader, Section, Skeleton, Toggle } from '@/components/ui';
import { severityPill } from '@/lib/client/format';
import type { AlertRule, MetricKey, Severity } from '@/lib/types';

const METRIC_LABEL: Record<MetricKey, string> = {
  cpu: 'CPU %', mem: 'Memory %', latency: 'p95 latency (ms)', errorRate: 'Error rate %', restarts: 'Restarts', rps: 'Requests/s',
};

export default function AlertsPage() {
  const { state, call, toast } = useSre();
  const [name, setName] = useState('');
  const [metric, setMetric] = useState<MetricKey>('cpu');
  const [op, setOp] = useState<'>' | '<'>('>');
  const [threshold, setThreshold] = useState('80');
  const [forSamples, setForSamples] = useState('3');
  const [severity, setSeverity] = useState<Severity>('warning');

  if (!state) return <><PageHeader title="Alert rules" /><Skeleton className="h-96" /></>;

  const firing = state.alertStates.filter((a) => a.firing);
  const near = state.alertStates.filter((a) => !a.firing && a.pending > 0);

  return (
    <>
      <PageHeader
        title="Alert rules"
        subtitle="Rules are evaluated for every service every 2 seconds. A rule fires after N consecutive breaches, opens an incident, and posts to Slack for critical alerts when a webhook is configured."
        actions={<span className={`${firing.length ? 'pill-red' : 'pill-green'}`}>{firing.length} firing</span>}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section className="xl:col-span-2" title="Rules" hint="edit thresholds inline · toggle to pause">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[680px]">
              <thead>
                <tr className="border-b border-white/[0.05]">
                  <th className="table-th">Rule</th><th className="table-th">Metric</th><th className="table-th">Condition</th>
                  <th className="table-th">Samples</th><th className="table-th">Severity</th><th className="table-th">Enabled</th><th className="table-th" />
                </tr>
              </thead>
              <tbody>
                {state.rules.map((r) => (
                  <RuleRow key={r.id} rule={r} onToggle={(v) => call('PATCH', `/api/alerts/${r.id}`, { enabled: v })} onSave={(t) => call('PATCH', `/api/alerts/${r.id}`, { threshold: t })} onDelete={async () => {
                    if (!confirm(`Delete rule "${r.name}"?`)) return;
                    const res = await call('DELETE', `/api/alerts/${r.id}`);
                    if (res !== undefined) toast('Rule deleted', 'ok');
                  }} />
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="New rule" hint="fires on every service">
          <form
            className="flex flex-col gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await call('POST', '/api/alerts', { name, metric, op, threshold: Number(threshold), forSamples: Number(forSamples), severity });
              if (res) { toast('Rule created', 'ok'); setName(''); }
            }}
          >
            <label className="flex flex-col gap-1 text-xs text-mist-300">Name
              <input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Checkout CPU high" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-mist-300">Metric
              <select className="select" value={metric} onChange={(e) => setMetric(e.target.value as MetricKey)}>
                {Object.entries(METRIC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="flex flex-col gap-1 text-xs text-mist-300">Operator
                <select className="select" value={op} onChange={(e) => setOp(e.target.value as '>' | '<')}><option value=">">&gt;</option><option value="<">&lt;</option></select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-mist-300">Threshold
                <input className="input" type="number" required value={threshold} onChange={(e) => setThreshold(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-mist-300">Samples
                <input className="input" type="number" min={1} max={30} value={forSamples} onChange={(e) => setForSamples(e.target.value)} />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-xs text-mist-300">Severity
              <select className="select" value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
                <option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Info</option>
              </select>
            </label>
            <p className="text-[11px] text-mist-400">Samples are 2-second evaluations: 3 samples ≈ 6 seconds of sustained breach.</p>
            <button className="btn-primary" type="submit">Create rule</button>
          </form>
        </Section>
      </div>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Section title="Currently firing" hint="rule × service">
          {firing.length ? (
            <ul className="flex flex-col gap-2">
              {firing.map((a) => (
                <li key={a.ruleId + a.serviceId} className="flex items-center gap-3 rounded-xl border border-white/[0.05] bg-ink-900/50 p-3 text-sm">
                  <span className={severityPill(a.severity)}>{a.severity}</span>
                  <span className="min-w-0 flex-1 truncate">{a.ruleName} · <span className="text-mist-300">{a.serviceName}</span></span>
                  <span className="font-mono text-mist-200">{a.value}</span>
                </li>
              ))}
            </ul>
          ) : <Empty title="Nothing firing" hint="All rules are within thresholds." />}
        </Section>
        <Section title="Approaching threshold" hint="breaching, but not yet for enough samples">
          {near.length ? (
            <ul className="flex flex-col gap-2">
              {near.slice(0, 12).map((a) => (
                <li key={a.ruleId + a.serviceId} className="flex items-center gap-3 rounded-xl border border-white/[0.05] bg-ink-900/50 p-3 text-sm">
                  <span className="min-w-0 flex-1 truncate">{a.ruleName} · <span className="text-mist-300">{a.serviceName}</span></span>
                  <span className="pill-amber">{a.pending} sample(s)</span>
                </li>
              ))}
            </ul>
          ) : <Empty title="No pending breaches" />}
        </Section>
      </section>
    </>
  );
}

function RuleRow({ rule, onToggle, onSave, onDelete }: { rule: AlertRule; onToggle: (v: boolean) => void; onSave: (t: number) => void; onDelete: () => void }) {
  const [value, setValue] = useState(String(rule.threshold));
  const dirty = Number(value) !== rule.threshold;
  return (
    <tr className="border-b border-white/[0.03] transition hover:bg-white/[0.02]">
      <td className="table-td font-medium text-mist-100">{rule.name}</td>
      <td className="table-td text-xs text-mist-300">{METRIC_LABEL[rule.metric]}</td>
      <td className="table-td">
        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="text-mist-400">{rule.op}</span>
          <input className="input h-8 w-20 py-1 text-xs" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && dirty && onSave(Number(value))} aria-label={`Threshold for ${rule.name}`} />
          {dirty && <button className="btn-ghost btn-sm px-2 py-1" onClick={() => onSave(Number(value))}>Save</button>}
        </div>
      </td>
      <td className="table-td num text-xs">{rule.forSamples}</td>
      <td className="table-td"><span className={severityPill(rule.severity)}>{rule.severity}</span></td>
      <td className="table-td"><Toggle on={rule.enabled} onChange={onToggle} label={`Enable ${rule.name}`} /></td>
      <td className="table-td text-right"><button className="btn-danger btn-sm px-2" onClick={onDelete} aria-label={`Delete ${rule.name}`}><Trash2 size={13} /></button></td>
    </tr>
  );
}
