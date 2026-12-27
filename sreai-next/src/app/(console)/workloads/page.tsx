'use client';

import { useState } from 'react';
import { Minus, Plus, RotateCw, Zap } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { Empty, PageHeader, Section, Skeleton, StatusDot } from '@/components/ui';
import { duration, pct } from '@/lib/client/format';
import type { FaultType, PodStatus } from '@/lib/types';

const FAULTS: { type: FaultType; label: string }[] = [
  { type: 'cpu', label: 'CPU spike' },
  { type: 'latency', label: 'Latency' },
  { type: 'errors', label: 'Error burst' },
  { type: 'memleak', label: 'Memory leak' },
  { type: 'crash', label: 'Crash loop' },
  { type: 'db-slow', label: 'Slow DB' },
];

const POD_TONE: Record<PodStatus, string> = {
  Running: 'text-neon-green',
  Pending: 'text-neon-amber',
  CrashLoopBackOff: 'text-neon-red',
  Terminating: 'text-mist-400',
};

export default function WorkloadsPage() {
  const { state, call, toast } = useSre();
  const [faultType, setFaultType] = useState<FaultType>('latency');
  const [faultTarget, setFaultTarget] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | PodStatus>('');

  if (!state) return <><PageHeader title="Pods & scaling" /><Skeleton className="h-96" /></>;

  const pods = state.pods.filter((p) => !statusFilter || p.status === statusFilter);
  const ready = state.pods.filter((p) => p.ready).length;
  const target = faultTarget || state.services[0]?.id || '';

  return (
    <>
      <PageHeader
        title="Pods & scaling"
        subtitle="Replica control for every service, plus demo chaos drills to rehearse the alert → incident → runbook loop. Faults only affect the simulation."
        actions={<span className="pill-violet">{ready}/{state.pods.length} ready</span>}
      />

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section className="xl:col-span-2" title="Services" hint="scale replicas · restart rolls pods one at a time">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {state.services.map((s) => {
              const pct100 = s.desiredReplicas ? Math.round((s.readyPods / s.desiredReplicas) * 100) : 0;
              return (
                <div key={s.id} className="panel-hover fade-in flex flex-col gap-3 p-4">
                  <div className="flex items-center gap-2">
                    <StatusDot health={s.health} />
                    <span className="truncate font-medium text-mist-100">{s.name}</span>
                    <span className="ml-auto font-mono text-[11px] text-mist-400">{s.version}</span>
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-mist-400"><span>{s.readyPods} of {s.desiredReplicas} ready</span><span>{pct100}%</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-white/5">
                      <div className="h-full rounded-full bg-gradient-to-r from-neon-cyan to-neon-green transition-[width] duration-700" style={{ width: `${pct100}%` }} />
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-mist-300">
                    <span>CPU {pct(s.cpu)}</span><span>Mem {pct(s.mem)}</span><span>↻ {s.restarts}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button className="btn-ghost btn-sm" aria-label={`Scale ${s.name} in`} disabled={s.desiredReplicas <= 1} onClick={() => call('POST', `/api/services/${s.id}/scale`, { replicas: s.desiredReplicas - 1 })}><Minus size={14} /></button>
                    <span className="w-16 text-center font-mono">{s.desiredReplicas} replicas</span>
                    <button className="btn-ghost btn-sm" aria-label={`Scale ${s.name} out`} disabled={s.desiredReplicas >= 8} onClick={() => call('POST', `/api/services/${s.id}/scale`, { replicas: s.desiredReplicas + 1 })}><Plus size={14} /></button>
                    <button className="btn-ghost btn-sm ml-auto" onClick={async () => {
                      const r = await call<{ pods: number }>('POST', `/api/services/${s.id}/restart`);
                      if (r) toast(`Restarting ${r.pods} pod(s) of ${s.name}`, 'info');
                    }}><RotateCw size={13} /> Restart</button>
                  </div>
                </div>
              );
            })}
          </div>
        </Section>

        <Section title="Chaos drill" hint="demo only · simulated faults">
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-xs text-mist-300">Service
              <select className="select" value={target} onChange={(e) => setFaultTarget(e.target.value)}>
                {state.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {FAULTS.map((f) => (
                <button key={f.type} className={`chip justify-center ${faultType === f.type ? 'chip-on' : ''}`} onClick={() => setFaultType(f.type)}>{f.label}</button>
              ))}
            </div>
            <button className="btn-primary" disabled={!target} onClick={async () => {
              const r = await call('POST', `/api/services/${target}/chaos`, { type: faultType });
              if (r) toast(`Injected ${faultType} fault on ${state.services.find((s) => s.id === target)?.name ?? target}`, 'info');
            }}>
              <Zap size={15} /> Inject fault
            </button>
            <button className="btn-ghost btn-sm" disabled={!target} onClick={async () => {
              const r = await call<{ cleared: number }>('DELETE', `/api/services/${target}/chaos`);
              if (r) toast(`Cleared ${r.cleared} fault(s)`, 'ok');
            }}>Clear faults on this service</button>
            <div className="text-[11px] text-mist-400">Active faults: {state.services.reduce((n, s) => n + s.activeFaults.length, 0)}</div>
          </div>
        </Section>
      </section>

      <Section title="Pods" hint={`${pods.length} shown`} actions={
        <select className="select h-8 w-auto py-1 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as '' | PodStatus)} aria-label="Pod status">
          <option value="">All statuses</option>
          <option value="Running">Running</option>
          <option value="Pending">Pending</option>
          <option value="CrashLoopBackOff">CrashLoopBackOff</option>
        </select>
      }>
        {pods.length ? (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead><tr className="border-b border-white/[0.05]"><th className="table-th">Pod</th><th className="table-th">Service</th><th className="table-th">Node</th><th className="table-th">Status</th><th className="table-th text-right">Restarts</th><th className="table-th text-right">Age</th><th className="table-th" /></tr></thead>
              <tbody>
                {pods.map((p) => (
                  <tr key={p.id} className="border-b border-white/[0.03] transition hover:bg-white/[0.02]">
                    <td className="table-td font-mono text-xs text-mist-100">{p.name}</td>
                    <td className="table-td text-xs">{p.serviceName}</td>
                    <td className="table-td font-mono text-[11px] text-mist-400">{p.node}</td>
                    <td className={`table-td text-xs ${POD_TONE[p.status]}`}>{p.status}</td>
                    <td className="table-td num text-right">{p.restarts}</td>
                    <td className="table-td num text-right text-xs text-mist-400">{duration(p.ageSec)}</td>
                    <td className="table-td text-right"><button className="btn-ghost btn-sm px-2 py-1" onClick={() => call('POST', `/api/pods/${p.id}/restart`)}>Restart</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No pods match" />}
      </Section>
    </>
  );
}
