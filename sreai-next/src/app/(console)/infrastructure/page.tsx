'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, RotateCw, TrendingUp } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { AreaChart, Empty, Gauge, PageHeader, Section, Skeleton, StatusDot } from '@/components/ui';
import { ago, healthPill, pct } from '@/lib/client/format';
import type { Service } from '@/lib/types';

const TopologyScene = dynamic(() => import('@/components/three/TopologyScene'), {
  ssr: false,
  loading: () => <Skeleton className="h-[480px] w-full" />,
});

type SortKey = 'name' | 'health' | 'rps' | 'latency' | 'errorRate' | 'cpu' | 'mem';

export default function InfrastructurePage() {
  const { state, call, toast } = useSre();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('health');
  const [filter, setFilter] = useState<'all' | 'issues'>('all');

  // Honour ?service=<id> deep links from other pages (read on mount, no SSR dependency).
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('service');
    if (id) setSelectedId(id);
  }, []);

  const services = state?.services ?? [];
  const selected = services.find((s) => s.id === (selectedId ?? services.find((x) => x.health !== 'healthy')?.id ?? services[0]?.id));

  const rows = useMemo(() => {
    const order = { down: 0, degraded: 1, healthy: 2 } as const;
    const list = services.filter((s) => filter === 'all' || s.health !== 'healthy');
    return [...list].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'health') return order[a.health] - order[b.health];
      return (b[sort] as number) - (a[sort] as number);
    });
  }, [services, sort, filter]);

  if (!state) {
    return (
      <>
        <PageHeader title="Infrastructure" subtitle="Dependency topology, pods and capacity." />
        <Skeleton className="h-[480px]" />
      </>
    );
  }

  const pods = selected ? state.pods.filter((p) => p.serviceId === selected.id) : [];
  const forecast = state.forecasts.filter((f) => f.serviceId === selected?.id || f.serviceId === 'this-host');
  const topo = (
    <TopologyScene services={services} pods={state.pods} host={state.host} selectedId={selected?.id ?? null} onSelect={setSelectedId} height={480} />
  );

  return (
    <>
      <PageHeader
        title="Infrastructure"
        subtitle="Layered dependency map: edge at the top, data at the bottom. Orbiting dots are pods (green running, amber pending, red crash-looping). The torus knot is this real machine."
        actions={<span className="pill-violet">{services.length} services · {state.pods.length} pods</span>}
      />

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section className="xl:col-span-2" title="Topology" hint="drag to orbit · click a node to inspect">
          {topo}
        </Section>

        <Section title={selected?.name ?? 'Service'} hint={selected ? `${selected.kind} · ${selected.zone} · ${selected.version}` : ''} actions={selected && <span className={healthPill(selected.health)}>{selected.health}</span>}>
          {selected ? (
            <div className="flex flex-col gap-4">
              <p className="text-xs text-mist-400">{selected.description}</p>
              <div className="flex justify-around">
                <Gauge value={selected.cpu} label="CPU" size={84} />
                <Gauge value={selected.mem} label="Memory" size={84} />
                <Gauge value={Math.min(100, selected.errorRate * 4)} color={selected.errorRate > 2 ? '#ff5c7c' : '#37e39b'} label="Errors" sub={`${selected.errorRate.toFixed(2)}%`} size={84} />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-mist-400"><span>p95 latency</span><span className="font-mono">{Math.round(selected.latency)} ms (baseline {selected.baseLatency})</span></div>
                <AreaChart data={selected.history.map((h) => h.latency)} height={64} color="#8a7cff" labels={false} min={0} />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-mist-400"><span>requests/s</span><span className="font-mono">{Math.round(selected.rps)}</span></div>
                <AreaChart data={selected.history.map((h) => h.rps)} height={48} color="#35e5ff" labels={false} min={0} />
              </div>

              {selected.activeFaults.length > 0 && (
                <div className="rounded-xl border border-neon-amber/25 bg-neon-amber/5 p-3 text-xs text-neon-amber">
                  {selected.activeFaults.map((f) => <div key={f.id}>⚠ {f.label}</div>)}
                </div>
              )}

              {/* Scaling */}
              <div className="rounded-xl border border-white/[0.06] bg-ink-900/50 p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="cap">Replicas</span>
                  <span className="font-mono text-mist-300">{selected.readyPods} ready / {selected.desiredReplicas} desired</span>
                </div>
                <div className="flex items-center gap-2">
                  <button className="btn-ghost btn-sm" aria-label="Scale in" disabled={selected.desiredReplicas <= 1} onClick={() => call('POST', `/api/services/${selected.id}/scale`, { replicas: selected.desiredReplicas - 1 })}><Minus size={14} /></button>
                  <div className="flex-1 text-center font-mono text-lg">{selected.desiredReplicas}</div>
                  <button className="btn-ghost btn-sm" aria-label="Scale out" disabled={selected.desiredReplicas >= 8} onClick={() => call('POST', `/api/services/${selected.id}/scale`, { replicas: selected.desiredReplicas + 1 })}><Plus size={14} /></button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  className="btn-primary btn-sm"
                  onClick={async () => {
                    const r = await call<{ pods: number }>('POST', `/api/services/${selected.id}/restart`);
                    if (r) toast(`Rolling restart of ${r.pods} pod(s) on ${selected.name}`, 'ok');
                  }}
                >
                  <RotateCw size={14} /> Rolling restart
                </button>
                <Link href={`/deployments?service=${selected.id}`} className="btn-ghost btn-sm"><TrendingUp size={14} /> Deploy</Link>
                <Link href={`/logs?service=${selected.id}`} className="btn-ghost btn-sm">Logs</Link>
              </div>

              {/* Pods */}
              <div>
                <div className="cap mb-2">Pods</div>
                <ul className="flex flex-col gap-1.5">
                  {pods.map((p) => (
                    <li key={p.id} className="flex items-center gap-2 rounded-lg border border-white/[0.05] bg-ink-900/40 px-2.5 py-2 text-xs">
                      <StatusDot health={p.ready ? 'healthy' : p.status === 'CrashLoopBackOff' ? 'down' : 'degraded'} />
                      <span className="min-w-0 flex-1 truncate font-mono text-mist-200">{p.name}</span>
                      <span className={p.status === 'Running' ? 'text-neon-green' : p.status === 'CrashLoopBackOff' ? 'text-neon-red' : 'text-neon-amber'}>{p.status}</span>
                      <span className="font-mono text-mist-400">↻{p.restarts}</span>
                      <button className="btn-ghost btn-sm px-2 py-1" onClick={() => call('POST', `/api/pods/${p.id}/restart`)}>Restart</button>
                    </li>
                  ))}
                  {!pods.length && <Empty title="No pods" />}
                </ul>
              </div>

              <div className="text-[11px] text-mist-400">Dependencies: {selected.deps.length ? selected.deps.join(', ') : 'none (data tier)'}</div>
            </div>
          ) : (
            <Empty title="Select a service" hint="Click a node in the topology or a row in the table." />
          )}
        </Section>
      </section>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section className="xl:col-span-2" title="All services" hint="sort and filter · click a row to inspect"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <select className="select h-8 w-auto py-1 text-xs" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort">
                <option value="health">Sort: health</option>
                <option value="name">Sort: name</option>
                <option value="rps">Sort: requests</option>
                <option value="latency">Sort: latency</option>
                <option value="errorRate">Sort: errors</option>
                <option value="cpu">Sort: CPU</option>
                <option value="mem">Sort: memory</option>
              </select>
              <button className={`chip ${filter === 'issues' ? 'chip-on' : ''}`} onClick={() => setFilter(filter === 'all' ? 'issues' : 'all')}>{filter === 'issues' ? 'Showing issues' : 'All'}</button>
            </div>
          }
        >
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead>
                <tr className="border-b border-white/[0.05]">
                  <th className="table-th">Service</th><th className="table-th">Health</th><th className="table-th">Version</th>
                  <th className="table-th text-right">Pods</th><th className="table-th text-right">req/s</th><th className="table-th text-right">p95</th>
                  <th className="table-th text-right">Err</th><th className="table-th text-right">CPU</th><th className="table-th text-right">Mem</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s: Service) => (
                  <tr key={s.id} onClick={() => setSelectedId(s.id)} className={`cursor-pointer border-b border-white/[0.03] transition hover:bg-white/[0.03] ${selected?.id === s.id ? 'bg-neon-cyan/[0.05]' : ''}`}>
                    <td className="table-td"><div className="flex items-center gap-2"><StatusDot health={s.health} /><span className="text-mist-100">{s.name}</span><span className="text-[11px] text-mist-400">{s.kind}</span></div></td>
                    <td className="table-td"><span className={healthPill(s.health)}>{s.health}</span></td>
                    <td className="table-td font-mono text-xs">{s.version}</td>
                    <td className="table-td num text-right">{s.readyPods}/{s.desiredReplicas}</td>
                    <td className="table-td num text-right">{Math.round(s.rps)}</td>
                    <td className={`table-td num text-right ${s.latency > s.baseLatency * 3 ? 'text-neon-amber' : ''}`}>{Math.round(s.latency)}ms</td>
                    <td className={`table-td num text-right ${s.errorRate > 2 ? 'text-neon-red' : ''}`}>{s.errorRate.toFixed(2)}%</td>
                    <td className="table-td num text-right">{pct(s.cpu)}</td>
                    <td className="table-td num text-right">{pct(s.mem)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="Real host & capacity forecast" hint="linear trend over recent samples">
          <div className="flex flex-col gap-4 text-sm">
            {state.host && (
              <div className="grid grid-cols-3 gap-2">
                <Gauge value={state.host.cpuPct} label="CPU" size={76} />
                <Gauge value={state.host.memPct} label="Memory" size={76} />
                <Gauge value={state.host.diskPct} label="Disk" size={76} />
              </div>
            )}
            <div className="text-[11px] text-mist-400">
              {state.host ? `${state.host.hostname} · ${state.host.platform}/${state.host.arch} · sampled ${ago(state.host.ts)}` : 'Host metrics unavailable'}
            </div>
            <ul className="flex flex-col gap-2">
              {(forecast.length ? forecast : state.forecasts.slice(0, 4)).map((f) => (
                <li key={f.serviceId + f.metric} className="rounded-xl border border-white/[0.05] bg-ink-900/50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-mist-100">{f.serviceName}</span>
                    <span className="font-mono text-[11px] text-mist-400">{f.metric} {f.current}%</span>
                  </div>
                  <div className={`mt-1 text-xs ${f.minutesToFull !== null && f.minutesToFull < 30 ? 'text-neon-red' : f.minutesToFull !== null ? 'text-neon-amber' : 'text-neon-green'}`}>{f.verdict}</div>
                </li>
              ))}
            </ul>
          </div>
        </Section>
      </section>
    </>
  );
}
