'use client';

import { useEffect, useState } from 'react';
import { Rocket, RotateCcw } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { Empty, PageHeader, Section, Skeleton } from '@/components/ui';
import { dateTime, duration } from '@/lib/client/format';
import type { Deployment, DeployStatus } from '@/lib/types';

const STATUS_PILL: Record<DeployStatus, string> = {
  in_progress: 'pill-cyan',
  succeeded: 'pill-green',
  failed: 'pill-red',
  rolled_back: 'pill-mute',
};

export default function DeploymentsPage() {
  const { state, call, toast } = useSre();
  const [serviceId, setServiceId] = useState('');
  const [version, setVersion] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get('service');
    if (s) setServiceId(s);
  }, []);

  if (!state) return <><PageHeader title="Deployments" /><Skeleton className="h-96" /></>;

  const deployments = state.deployments;
  const active = deployments.filter((d) => d.status === 'in_progress').length;
  const selected = state.services.find((s) => s.id === serviceId);

  return (
    <>
      <PageHeader
        title="Deployments"
        subtitle="Rollouts progress pod by pod. Roll back any release in one click; rollbacks are recorded in the audit trail and the incident timeline. Rollouts here are simulated (demo)."
        actions={<span className={active ? 'pill-cyan' : 'pill-mute'}>{active} in progress</span>}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section className="xl:col-span-2" title="Release history" hint="newest first">
          {deployments.length ? (
            <ol className="relative flex flex-col gap-3 border-l border-white/10 pl-5">
              {deployments.map((d: Deployment) => (
                <li key={d.id} className="fade-in relative rounded-xl border border-white/[0.05] bg-ink-900/50 p-4">
                  <span className={`absolute -left-[27px] top-5 h-3 w-3 rounded-full ${d.status === 'succeeded' ? 'bg-neon-green' : d.status === 'in_progress' ? 'animate-pulse bg-neon-cyan' : d.status === 'failed' ? 'bg-neon-red' : 'bg-mist-400'}`} />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-mist-100">{d.serviceName}</span>
                    <span className="font-mono text-xs text-mist-300">{d.fromVersion} → {d.toVersion}</span>
                    {d.isRollback && <span className="pill-amber">rollback</span>}
                    <span className={`${STATUS_PILL[d.status]} ml-auto`}>{d.status.replace('_', ' ')}</span>
                  </div>
                  {d.status === 'in_progress' && (
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/5">
                      <div className="h-full origin-left animate-[shimmer_1.6s_linear_infinite] rounded-full bg-gradient-to-r from-neon-cyan to-neon-violet" style={{ width: '100%' }} />
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-mist-400">
                    <span>{d.actor}</span>
                    <span>{dateTime(d.startedAt)}</span>
                    <span>{d.finishedAt ? `took ${duration(Math.round((d.finishedAt - d.startedAt) / 1000))}` : `running for ${duration(Math.round((Date.now() - d.startedAt) / 1000))}`}</span>
                    {d.reason && <span className="text-mist-300">“{d.reason}”</span>}
                  </div>
                  {(d.status === 'succeeded' || d.status === 'failed') && !d.isRollback && (
                    <button className="btn-ghost btn-sm mt-3" onClick={async () => {
                      const r = await call('POST', `/api/deployments/${d.id}/rollback`);
                      if (r) toast(`Rolled ${d.serviceName} back to ${d.fromVersion}`, 'ok');
                    }}>
                      <RotateCcw size={13} /> Roll back to {d.fromVersion}
                    </button>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <Empty title="No deployments yet" hint="Trigger a rollout on the right." icon={<Rocket size={28} />} />
          )}
        </Section>

        <Section title="New rollout" hint="simulated (demo) · pods replaced gradually">
          <form
            className="flex flex-col gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const r = await call('POST', '/api/deployments', { serviceId, version: version || undefined, reason });
              setBusy(false);
              if (r) { toast(`Rollout started for ${selected?.name ?? serviceId}`, 'ok'); setReason(''); setVersion(''); }
            }}
          >
            <label className="flex flex-col gap-1 text-xs text-mist-300">Service
              <select required className="select" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                <option value="">Choose a service…</option>
                {state.services.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.version})</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-mist-300">Version (optional, v1.2.3)
              <input className="input font-mono" value={version} onChange={(e) => setVersion(e.target.value)} placeholder={selected ? 'auto: next patch' : 'v1.2.3'} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-mist-300">Reason
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Hotfix for checkout timeouts" />
            </label>
            <button className="btn-primary" disabled={busy || !serviceId} type="submit"><Rocket size={15} /> {busy ? 'Starting…' : 'Deploy'}</button>
          </form>
          {selected && (
            <div className="mt-4 rounded-xl bg-ink-900/60 p-3 text-xs text-mist-300">
              <div>Current: <span className="font-mono">{selected.version}</span></div>
              <div>Previous: <span className="font-mono">{selected.previousVersion}</span></div>
              <div className="mt-1 text-mist-400">Error rate {selected.errorRate.toFixed(2)}% · p95 {Math.round(selected.latency)} ms</div>
            </div>
          )}
        </Section>
      </div>
    </>
  );
}
