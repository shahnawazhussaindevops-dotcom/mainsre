'use client';

import { useState } from 'react';
import { CheckCircle2, CircleDashed, Loader2, Play, Plus, ShieldAlert, Terminal, Trash2, XCircle } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { Empty, PageHeader, Section, Skeleton } from '@/components/ui';
import { ago, severityPill } from '@/lib/client/format';
import type { ExecutionStep, Runbook, RunbookExecution, Service } from '@/lib/types';

const RISK_PILL: Record<string, string> = { safe: 'pill-green', caution: 'pill-amber', destructive: 'pill-red' };

export default function RunbooksPage() {
  const { state, call, toast } = useSre();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [target, setTarget] = useState<string>('');
  const [creating, setCreating] = useState(false);

  if (!state) return <><PageHeader title="Runbooks" /><Skeleton className="h-96" /></>;

  const runbook = state.runbooks.find((r) => r.id === (selectedId ?? state.runbooks[0]?.id));
  const runs = state.executions.filter((e) => e.runbookId === runbook?.id).slice(0, 8);
  const latest = state.executions[0];
  const svc: Service | undefined = state.services.find((s) => s.id === target);

  return (
    <>
      <PageHeader
        title="Runbooks"
        subtitle="Step-by-step remediation. Each step shows its risk. Steps marked as local run a real read-only command on this host when local execution is enabled; everything else is simulated against the demo fleet."
        actions={
          <button className="btn-primary btn-sm" onClick={() => setCreating((v) => !v)}><Plus size={14} /> {creating ? 'Close' : 'New runbook'}</button>
        }
      />

      {creating && <NewRunbook onDone={() => setCreating(false)} />}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section title="Library" hint={`${state.runbooks.length} runbooks`}>
          <ul className="flex flex-col gap-2">
            {state.runbooks.map((r) => (
              <li key={r.id}>
                <button onClick={() => setSelectedId(r.id)} className={`panel-hover flex w-full flex-col gap-1.5 rounded-xl p-3 text-left ${runbook?.id === r.id ? 'border-neon-cyan/40 bg-neon-cyan/[0.04]' : ''}`}>
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-mist-100">{r.name}</span>
                    <span className={`${severityPill(r.severity)} ml-auto`}>{r.severity}</span>
                  </div>
                  <div className="line-clamp-2 text-xs text-mist-400">{r.description}</div>
                  <div className="flex gap-1 text-[10px] text-mist-400">{r.builtin ? 'built-in' : 'custom'} · {r.steps.length} steps</div>
                </button>
              </li>
            ))}
          </ul>
        </Section>

        <Section className="xl:col-span-2" title={runbook?.name ?? 'Runbook'} hint={runbook?.description}
          actions={runbook && !runbook.builtin && (
            <button className="btn-danger btn-sm" onClick={async () => {
              if (!confirm('Delete this custom runbook?')) return;
              const r = await call('DELETE', `/api/runbooks/${runbook.id}`);
              if (r !== undefined) { toast('Runbook deleted', 'ok'); setSelectedId(null); }
            }}><Trash2 size={13} /></button>
          )}
        >
          {runbook ? (
            <div className="flex flex-col gap-4">
              <ol className="flex flex-col gap-2">
                {runbook.steps.map((st, i) => (
                  <li key={i} className="flex items-start gap-3 rounded-xl border border-white/[0.05] bg-ink-900/50 p-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/5 font-mono text-[11px] text-mist-300">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm text-mist-100">{st.title}</span>
                        <span className={RISK_PILL[st.risk]}>{st.risk}</span>
                        {st.localCommand && <span className="pill-cyan"><Terminal size={10} /> local-capable</span>}
                      </div>
                      <code className="mt-1 block break-all font-mono text-[11px] text-mist-400">$ {st.command}</code>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="flex flex-wrap items-end gap-2 rounded-xl border border-white/[0.06] bg-ink-900/60 p-3">
                <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-xs text-mist-300">Target service
                  <select className="select" value={target} onChange={(e) => setTarget(e.target.value)}>
                    <option value="">{runbook.effect === 'none' ? 'Not applicable' : 'Choose…'}</option>
                    {state.services.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.health}</option>)}
                  </select>
                </label>
                <button
                  className="btn-primary"
                  disabled={runbook.effect !== 'none' && !svc}
                  onClick={async () => {
                    const r = await call<RunbookExecution>('POST', `/api/runbooks/${runbook.id}/run`, { serviceId: runbook.effect === 'none' ? null : target });
                    if (r) toast(`Runbook "${runbook.name}" started`, 'ok');
                  }}
                >
                  <Play size={15} /> Run runbook
                </button>
              </div>

              {runs.length > 0 && (
                <div>
                  <div className="cap mb-2">Run history</div>
                  <div className="flex flex-col gap-3">{runs.map((r) => <ExecutionCard key={r.id} run={r} />)}</div>
                </div>
              )}
              {!runs.length && <div className="text-xs text-mist-400">No runs yet. Results will appear here, step by step.</div>}
            </div>
          ) : (
            <Empty title="Select a runbook" />
          )}
        </Section>
      </div>

      {latest && !runs.length && <div className="text-xs text-mist-400">Latest execution across all runbooks: {latest.runbookName} · {ago(latest.startedAt)}</div>}
    </>
  );
}

function ExecutionCard({ run }: { run: RunbookExecution }) {
  return (
    <div className="panel fade-in p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {run.status === 'running' ? <Loader2 size={15} className="animate-spin text-neon-cyan" /> : run.status === 'succeeded' ? <CheckCircle2 size={15} className="text-neon-green" /> : <XCircle size={15} className="text-neon-red" />}
        <span className="text-sm font-medium">{run.runbookName}</span>
        {run.serviceName && <span className="text-xs text-mist-400">on {run.serviceName}</span>}
        <span className="ml-auto text-[11px] text-mist-400">{ago(run.startedAt)}</span>
      </div>
      <ol className="flex flex-col gap-2 border-l border-white/10 pl-4">
        {run.steps.map((s, i) => <StepRow key={i} step={s} />)}
      </ol>
      {run.summary && <div className="mt-3 rounded-lg bg-ink-900/60 p-2.5 text-xs text-mist-300">{run.summary}</div>}
    </div>
  );
}

function StepRow({ step }: { step: ExecutionStep }) {
  const icon = step.status === 'done' ? <CheckCircle2 size={13} className="text-neon-green" />
    : step.status === 'running' ? <Loader2 size={13} className="animate-spin text-neon-cyan" />
    : step.status === 'failed' ? <XCircle size={13} className="text-neon-red" />
    : <CircleDashed size={13} className="text-mist-400" />;
  return (
    <li className="relative">
      <span className="absolute -left-[22px] top-0.5 bg-ink-900">{icon}</span>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-mist-100">{step.title}</span>
        <span className={step.mode === 'local' ? 'pill-cyan' : 'pill-violet'}>{step.mode === 'local' ? 'real · local' : 'simulated'}</span>
        {step.durationMs !== null && <span className="font-mono text-[10px] text-mist-400">{step.durationMs} ms</span>}
      </div>
      {step.output && <pre className="mt-1 whitespace-pre-wrap break-all rounded-lg bg-ink-950/80 p-2 font-mono text-[11px] text-mist-300">{step.output}</pre>}
    </li>
  );
}

function NewRunbook({ onDone }: { onDone: () => void }) {
  const { call, toast } = useSre();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<Runbook['severity']>('warning');
  const [steps, setSteps] = useState('Check pod status | kubectl get pods\nTail recent logs | kubectl logs --tail=200 deploy/app');

  return (
    <Section title="New custom runbook" hint="one step per line: title | command" actions={<ShieldAlert size={16} className="text-neon-amber" />}>
      <form className="grid gap-3 md:grid-cols-2" onSubmit={async (e) => {
        e.preventDefault();
        const parsed = steps.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
          const [title, ...rest] = l.split('|');
          return { title: title.trim(), command: rest.join('|').trim() || title.trim() };
        });
        const r = await call('POST', '/api/runbooks', { name, description, severity, steps: parsed });
        if (r) { toast('Runbook saved', 'ok'); onDone(); }
      }}>
        <label className="flex flex-col gap-1 text-xs text-mist-300">Name
          <input required className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-mist-300">Severity
          <select className="select" value={severity} onChange={(e) => setSeverity(e.target.value as Runbook['severity'])}>
            <option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Info</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-mist-300 md:col-span-2">Description
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-mist-300 md:col-span-2">Steps
          <textarea className="textarea font-mono text-xs" rows={5} value={steps} onChange={(e) => setSteps(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2 md:col-span-2">
          <button type="button" className="btn-ghost" onClick={onDone}>Cancel</button>
          <button type="submit" className="btn-primary">Save runbook</button>
        </div>
      </form>
    </Section>
  );
}
