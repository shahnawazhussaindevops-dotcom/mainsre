'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Bot, Cpu, HardDrive, MemoryStick, Radio, Sparkles } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { AreaChart, CountUp, Empty, Gauge, PageHeader, Section, Skeleton, StatusDot } from '@/components/ui';
import { RichText } from '@/components/ui/RichText';
import { ago, clock, duration, healthPill, levelClass, num, pct, severityPill, statusPill, HEALTH_COLOR } from '@/lib/client/format';
import type { Service } from '@/lib/types';

const FleetOrb = dynamic(() => import('@/components/three/FleetOrb'), {
  ssr: false,
  loading: () => <Skeleton className="h-[340px] w-full" />,
});

export default function DashboardPage() {
  const { state, error } = useSre();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected: Service | undefined = useMemo(() => {
    if (!state) return undefined;
    const id = selectedId ?? state.services.find((s) => s.health !== 'healthy')?.id ?? state.services[0]?.id;
    return state.services.find((s) => s.id === id);
  }, [state, selectedId]);

  if (!state) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Command center" subtitle="Connecting to the live telemetry stream…" />
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
        <Skeleton className="h-[420px]" />
        {error && <div className="text-sm text-neon-red">Cannot reach the API: {error}</div>}
      </div>
    );
  }

  const openInc = state.incidents.filter((i) => !['resolved', 'mitigated'].includes(i.status));
  const critical = openInc.filter((i) => i.severity === 'critical').length;
  const last = state.series.at(-1);
  const rpsSeries = state.series.map((p) => p.rps);
  const latSeries = state.series.map((p) => p.latency);
  const errSeries = state.series.map((p) => p.errorRate);
  const firing = state.alertStates.filter((a) => a.firing);
  const scoreColor = state.health.score >= 80 ? 'text-neon-green' : state.health.score >= 50 ? 'text-neon-amber' : 'text-neon-red';

  return (
    <>
      <PageHeader
        title="Command center"
        subtitle="Live view of the fleet. Services are simulated (demo); host metrics and uptime checks are real. Click a node in the 3D map to inspect it."
        actions={<Link href="/incidents" className="btn-ghost btn-sm">Open incidents <ArrowRight size={14} /></Link>}
      />

      {/* KPI row */}
      <section className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6" aria-label="Key metrics">
        <Kpi label="Health score" value={<span className={scoreColor}><CountUp value={state.health.score} /></span>} foot={`${state.health.healthy} healthy · ${state.health.degraded} degraded · ${state.health.down} down`} />
        <Kpi label="Services healthy" value={<><CountUp value={state.health.healthy} /><span className="text-mist-400">/{state.health.total}</span></>} foot={state.health.down ? `${state.health.down} down` : 'no outages'} tone={state.health.down ? 'red' : 'green'} />
        <Kpi label="Open incidents" value={<CountUp value={openInc.length} />} foot={critical ? `${critical} critical` : 'none critical'} tone={critical ? 'red' : openInc.length ? 'amber' : 'green'} />
        <Kpi label="Edge requests/s" value={<CountUp value={last?.rps ?? 0} />} foot="through edge-gateway" />
        <Kpi label="p95 latency" value={<><CountUp value={last?.latency ?? 0} /><span className="text-sm text-mist-400"> ms</span></>} foot="edge-gateway" tone={(last?.latency ?? 0) > 400 ? 'amber' : 'green'} />
        <Kpi label="SLO budget left" value={<><CountUp value={state.slo.budgetRemainingPct} digits={1} /><span className="text-sm text-mist-400">%</span></>} foot={`target ${state.slo.target}% · burn ${state.slo.burnRate.toFixed(2)}x`} tone={state.slo.budgetRemainingPct < 25 ? 'red' : 'green'} />
      </section>

      {/* 3D map + side panels */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section
          className="xl:col-span-2"
          title="Fleet map"
          hint="Nodes = services · colour = health · pulse = traffic · particles = live dependency calls"
          actions={<span className="pill-cyan"><Radio size={11} /> live</span>}
        >
          <FleetOrb services={state.services} selectedId={selected?.id ?? null} onSelect={setSelectedId} height={360} />
          <div className="mt-3 flex flex-wrap gap-2">
            {state.services.map((s) => (
              <button key={s.id} onClick={() => setSelectedId(s.id)} className={`chip ${selected?.id === s.id ? 'chip-on' : ''}`}>
                <StatusDot health={s.health} />{s.name}
              </button>
            ))}
          </div>
        </Section>

        <div className="flex flex-col gap-6">
          <Section title="Selected service" hint={selected ? `${selected.kind} · ${selected.zone}` : 'Select a service'} actions={selected && <span className={healthPill(selected.health)}>{selected.health}</span>}>
            {selected ? <ServiceCard svc={selected} /> : <Empty title="No services" />}
          </Section>

          <Section title="This host (real)" hint={`${state.host?.hostname ?? 'unknown'} · ${state.host?.platform ?? ''} · ${state.host?.cores ?? '?'} cores`}>
            {state.host ? (
              <div className="grid grid-cols-3 gap-2">
                <Gauge value={state.host.cpuPct} label="CPU" sub={`load ${state.host.load[0]?.toFixed(2) ?? '—'}`} size={88} />
                <Gauge value={state.host.memPct} label="Memory" sub={`${state.host.memUsedGb.toFixed(1)}/${state.host.memTotalGb.toFixed(1)} GB`} size={88} />
                <Gauge value={state.host.diskPct} label="Disk" sub={state.host.diskTotalGb ? `${state.host.diskUsedGb?.toFixed(0)}/${state.host.diskTotalGb.toFixed(0)} GB` : 'n/a'} size={88} />
                <div className="col-span-3 mt-1 text-center text-[11px] text-mist-400">uptime {duration(state.host.uptimeSec)} · node {state.host.nodeVersion}</div>
              </div>
            ) : (
              <Empty title="Host metrics unavailable" />
            )}
          </Section>
        </div>
      </section>

      {/* Charts */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Section title="Edge traffic" hint="requests per second through edge-gateway">
          <AreaChart data={rpsSeries} color="#35e5ff" formatY={(v) => `${Math.round(v)} rps`} />
        </Section>
        <Section title="p95 latency" hint="edge-gateway end-to-end, ms">
          <AreaChart data={latSeries} color="#8a7cff" formatY={(v) => `${Math.round(v)} ms`} min={0} />
        </Section>
        <Section title="Error rate" hint="share of 5xx responses at the edge, %">
          <AreaChart data={errSeries} color="#ff5c7c" formatY={(v) => `${v.toFixed(2)}%`} min={0} max={Math.max(5, ...errSeries)} />
        </Section>
      </section>

      {/* Work queue */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section title="Active incidents" hint="auto-detected and manual" actions={<Link href="/incidents" className="btn-ghost btn-sm">All</Link>}>
          {openInc.length ? (
            <ul className="flex flex-col gap-2">
              {openInc.slice(0, 5).map((i) => (
                <li key={i.id}>
                  <Link href={`/incidents?id=${i.id}`} className="panel-hover flex items-start gap-3 rounded-xl border border-white/[0.05] bg-ink-900/50 p-3">
                    <span className={severityPill(i.severity)}>{i.severity}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-mist-100">{i.title}</div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-mist-400">
                        <span className={statusPill(i.status)}>{i.status}</span>
                        <span>{ago(i.createdAt)}</span>
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="All clear" hint="No open incidents. Alert rules are evaluating every 2 seconds." />
          )}
          {firing.length > 0 && (
            <div className="mt-4 border-t border-white/[0.05] pt-3">
              <div className="cap mb-2">Firing alert rules</div>
              <div className="flex flex-wrap gap-1.5">
                {firing.slice(0, 6).map((a) => (
                  <span key={a.ruleId + a.serviceId} className={severityPill(a.severity)}>{a.serviceName}: {a.ruleName}</span>
                ))}
              </div>
            </div>
          )}
        </Section>

        <Section title="Recent deployments" hint="rollouts and rollbacks" actions={<Link href="/deployments" className="btn-ghost btn-sm">Deploy</Link>}>
          {state.deployments.length ? (
            <ul className="flex flex-col gap-2">
              {state.deployments.slice(0, 5).map((d) => (
                <li key={d.id} className="flex items-center gap-3 rounded-xl border border-white/[0.05] bg-ink-900/50 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-mist-100">{d.serviceName}</div>
                    <div className="font-mono text-[11px] text-mist-400">{d.fromVersion} → {d.toVersion} · {d.actor} · {ago(d.startedAt)}</div>
                  </div>
                  <span className={d.status === 'succeeded' ? 'pill-green' : d.status === 'in_progress' ? 'pill-cyan' : d.status === 'rolled_back' ? 'pill-mute' : 'pill-red'}>
                    {d.status.replace('_', ' ')}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No deployments yet" />
          )}
        </Section>

        <Section title="Live log tail" hint="newest lines · open Logs for filters" actions={<Link href="/logs" className="btn-ghost btn-sm">Logs</Link>}>
          <div className="scroll-thin flex max-h-72 flex-col gap-1 overflow-y-auto font-mono text-[11px] leading-relaxed">
            {state.logs.slice(-14).map((l) => (
              <div key={l.id} className="flex gap-2 fade-in">
                <span className="shrink-0 text-mist-400">{clock(l.ts)}</span>
                <span className={`w-11 shrink-0 font-semibold ${levelClass(l.level)}`}>{l.level}</span>
                <span className="shrink-0 text-neon-violet">{l.service}</span>
                <span className="min-w-0 truncate text-mist-300">{l.message}</span>
              </div>
            ))}
          </div>
        </Section>
      </section>

      <AiInsight openCount={openInc.length} critical={critical} />
    </>
  );
}

function Kpi({ label, value, foot, tone = 'cyan' }: { label: string; value: React.ReactNode; foot: string; tone?: 'cyan' | 'green' | 'amber' | 'red' }) {
  const bar = { cyan: 'from-neon-cyan', green: 'from-neon-green', amber: 'from-neon-amber', red: 'from-neon-red' }[tone];
  return (
    <div className="panel-hover relative overflow-hidden p-4">
      <div className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${bar} to-transparent opacity-70`} />
      <div className="cap">{label}</div>
      <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{value}</div>
      <div className="mt-1 truncate text-[11px] text-mist-400">{foot}</div>
    </div>
  );
}

function ServiceCard({ svc }: { svc: Service }) {
  const latSeries = svc.history.map((h) => h.latency);
  const cpuSeries = svc.history.map((h) => h.cpu);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Stat label="Version" value={svc.version} mono />
        <Stat label="Pods" value={`${svc.readyPods}/${svc.desiredReplicas} ready`} />
        <Stat label="Requests/s" value={num(svc.rps)} mono />
        <Stat label="Error rate" value={`${svc.errorRate.toFixed(2)}%`} mono tone={svc.errorRate > 2 ? 'red' : undefined} />
        <Stat label="p95" value={`${Math.round(svc.latency)} ms`} mono tone={svc.latency > svc.baseLatency * 3 ? 'amber' : undefined} />
        <Stat label="Restarts" value={String(svc.restarts)} mono tone={svc.restarts > 2 ? 'red' : undefined} />
      </div>
      <div>
        <div className="mb-1 flex justify-between text-[11px] text-mist-400"><span>p95 latency</span><span className="font-mono">{Math.round(svc.latency)} ms</span></div>
        <AreaChart data={latSeries} height={60} color={HEALTH_COLOR[svc.health]} labels={false} min={0} />
      </div>
      <div>
        <div className="mb-1 flex justify-between text-[11px] text-mist-400"><span>CPU</span><span className="font-mono">{pct(svc.cpu)}</span></div>
        <AreaChart data={cpuSeries} height={44} color="#35e5ff" labels={false} min={0} max={100} />
      </div>
      {svc.activeFaults.length > 0 && (
        <div className="rounded-xl border border-neon-amber/25 bg-neon-amber/5 p-3 text-xs text-neon-amber">
          {svc.activeFaults.map((f) => <div key={f.id}>⚠ {f.label}</div>)}
        </div>
      )}
      <Link href={`/infrastructure?service=${svc.id}`} className="btn-ghost btn-sm self-start">Open in topology <ArrowRight size={14} /></Link>
    </div>
  );
}

function Stat({ label, value, mono, tone }: { label: string; value: string; mono?: boolean; tone?: 'red' | 'amber' }) {
  const color = tone === 'red' ? 'text-neon-red' : tone === 'amber' ? 'text-neon-amber' : 'text-mist-100';
  return (
    <div className="rounded-xl border border-white/[0.05] bg-ink-900/50 p-2.5">
      <div className="cap text-[10px]">{label}</div>
      <div className={`mt-0.5 truncate ${mono ? 'font-mono' : ''} ${color}`}>{value}</div>
    </div>
  );
}

function AiInsight({ openCount, critical }: { openCount: number; critical: number }) {
  const [text, setText] = useState<string>('');
  const [source, setSource] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const question = openCount > 0 ? 'What is the root cause of the open incident and what should I do?' : 'How is the fleet doing? Anything I should watch?';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch('/api/assistant', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: question }) })
      .then((r) => r.json())
      .then((d: { reply?: string; source?: string }) => {
        if (cancelled) return;
        setText(d.reply ?? '');
        setSource(d.source ?? '');
      })
      .catch(() => undefined)
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // Re-run only when the incident picture meaningfully changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCount, critical]);

  return (
    <Section
      title="AI insight"
      hint={`source: ${source || '…'} · refreshes when incidents change`}
      actions={<Link href="/assistant" className="btn-ghost btn-sm"><Bot size={14} /> Ask</Link>}
    >
      <div className="flex gap-4">
        <div className="hidden shrink-0 rounded-xl bg-gradient-to-br from-neon-cyan/20 to-neon-violet/20 p-3 text-neon-cyan sm:block"><Sparkles size={22} /></div>
        <div className="min-w-0 flex-1">
          {loading && !text ? <Skeleton className="h-16" /> : <RichText text={text || 'Waiting for the assistant…'} />}
          <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-mist-400">
            <span className="chip"><Cpu size={12} /> CPU, memory and disk are read from this host</span>
            <span className="chip"><HardDrive size={12} /> uptime checks are real HTTP requests</span>
            <span className="chip"><MemoryStick size={12} /> service metrics come from the simulation</span>
          </div>
        </div>
      </div>
    </Section>
  );
}

