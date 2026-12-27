'use client';

import { useState } from 'react';
import { Pause, Play, Plus, RefreshCw, Trash2, Globe } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { AreaChart, BarSpark, Empty, PageHeader, Section, Skeleton, StatusDot } from '@/components/ui';
import { ago } from '@/lib/client/format';

function uptimePctOf(results: { ok: boolean }[]): number | null {
  if (!results.length) return null;
  return (results.filter((r) => r.ok).length / results.length) * 100;
}

export default function UptimePage() {
  const { state, call, toast } = useSre();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [method, setMethod] = useState<'GET' | 'HEAD'>('GET');
  const [expect, setExpect] = useState('200');
  const [interval, setInterval_] = useState('30');
  const [timeout, setTimeoutMs] = useState('5000');
  const [busy, setBusy] = useState(false);

  if (!state) return <><PageHeader title="Uptime" /><Skeleton className="h-96" /></>;

  const probes = state.probes;
  const real = probes.filter((p) => p.source === 'http');
  const allResults = probes.flatMap((p) => p.results);
  const overall = allResults.length ? (allResults.filter((r) => r.ok).length / allResults.length) * 100 : null;
  const up = probes.filter((p) => p.results.at(-1)?.ok).length;
  const down = probes.filter((p) => p.results.length && !p.results.at(-1)?.ok).length;

  return (
    <>
      <PageHeader
        title="Uptime monitoring"
        subtitle="Real HTTP checks run from this server on the interval you choose. Failing checks open incidents after 3 consecutive misses and close them when they recover. Demo checks mirror simulated services."
      />

      <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Checks" value={String(probes.length)} foot={`${real.length} real HTTP · ${probes.length - real.length} demo`} />
        <Stat label="Up now" value={String(up)} tone="green" foot={down ? `${down} down` : 'all responding'} />
        <Stat label="Success rate" value={overall === null ? '—' : `${overall.toFixed(2)}%`} tone={overall !== null && overall < 99 ? 'amber' : 'green'} foot="over retained samples" />
        <Stat label="Probe incidents" value={String(state.incidents.filter((i) => i.source === 'probe' && !['resolved', 'mitigated'].includes(i.status)).length)} tone="red" foot="currently open" />
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:col-span-2">
          {probes.map((p) => {
            const last = p.results.at(-1);
            const pctUp = uptimePctOf(p.results);
            return (
              <article key={p.id} className="panel-hover fade-in flex flex-col gap-3 p-4">
                <div className="flex items-start gap-3">
                  <StatusDot health={last ? (last.ok ? 'up' : 'down') : 'degraded'} pulse={Boolean(last?.ok)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-mist-100">{p.name}</span>
                      <span className={p.source === 'http' ? 'pill-green' : 'pill-violet'}>{p.source === 'http' ? 'real HTTP' : 'demo'}</span>
                      {!p.enabled && <span className="pill-mute">paused</span>}
                    </div>
                    <div className="truncate font-mono text-[11px] text-mist-400">{p.url}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-xl">{pctUp === null ? '—' : `${pctUp.toFixed(1)}%`}</div>
                    <div className="text-[10px] uppercase tracking-wider text-mist-400">uptime</div>
                  </div>
                </div>
                <BarSpark values={p.results.slice(-40).map((r) => r.latencyMs)} colors={p.results.slice(-40).map((r) => (r.ok ? '#37e39b' : '#ff5c7c'))} height={40} />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-mist-400">
                  <span>last check {ago(p.lastCheckedAt)}</span>
                  <span>latency <span className="font-mono text-mist-200">{last ? `${last.latencyMs} ms` : '—'}</span></span>
                  <span>status <span className="font-mono text-mist-200">{last?.status ?? (last?.error ? 'error' : '—')}</span></span>
                  <span>every {p.intervalSec}s</span>
                  {p.consecutiveFailures > 0 && <span className="text-neon-red">{p.consecutiveFailures} consecutive failures</span>}
                </div>
                {last?.error && !last.ok && <div className="rounded-lg bg-neon-red/10 px-2.5 py-1.5 text-xs text-neon-red">{last.error}</div>}
                <div className="flex flex-wrap gap-2">
                  <button className="btn-ghost btn-sm" onClick={async () => { const r = await call('POST', `/api/uptime/${p.id}/check`); if (r) toast(`${p.name}: ${r && (r as { results?: { ok: boolean }[] }).results?.at(-1)?.ok ? 'up' : 'check finished'}`, 'info'); }}>
                    <RefreshCw size={13} /> Run now
                  </button>
                  <button className="btn-ghost btn-sm" onClick={() => call('PATCH', `/api/uptime/${p.id}`, { enabled: !p.enabled })}>
                    {p.enabled ? <><Pause size={13} /> Pause</> : <><Play size={13} /> Resume</>}
                  </button>
                  {p.source === 'http' && (
                    <button className="btn-danger btn-sm" onClick={async () => { if (confirm(`Remove check "${p.name}"?`)) await call('DELETE', `/api/uptime/${p.id}`); }}>
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          {!probes.length && <Empty title="No checks yet" hint="Add an HTTP check on the right." />}
        </div>

        <div className="flex flex-col gap-6">
          <Section title="Add HTTP check" hint="performed by this server, for real">
            <form
              className="flex flex-col gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const r = await call('POST', '/api/uptime', { name, url, method, expectStatus: Number(expect), intervalSec: Number(interval), timeoutMs: Number(timeout) });
                setBusy(false);
                if (r) { toast('Check added — first result in a few seconds', 'ok'); setName(''); setUrl(''); }
              }}
            >
              <label className="flex flex-col gap-1 text-xs text-mist-300">Name
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Company website" />
              </label>
              <label className="flex flex-col gap-1 text-xs text-mist-300">URL
                <input className="input" required type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/health" />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-xs text-mist-300">Method
                  <select className="select" value={method} onChange={(e) => setMethod(e.target.value as 'GET' | 'HEAD')}><option>GET</option><option>HEAD</option></select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-mist-300">Expected status
                  <input className="input" type="number" value={expect} onChange={(e) => setExpect(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-mist-300">Interval (s)
                  <input className="input" type="number" min={10} value={interval} onChange={(e) => setInterval_(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-mist-300">Timeout (ms)
                  <input className="input" type="number" min={500} max={15000} value={timeout} onChange={(e) => setTimeoutMs(e.target.value)} />
                </label>
              </div>
              <button className="btn-primary" disabled={busy} type="submit"><Plus size={15} /> {busy ? 'Adding…' : 'Add check'}</button>
              <button type="button" className="btn-ghost btn-sm" onClick={async () => {
                const origin = window.location.origin;
                const r = await call('POST', '/api/uptime', { name: 'SREAI self-check', url: `${origin}/api/health`, method: 'GET', expectStatus: 200, intervalSec: 15, timeoutMs: 4000 });
                if (r) toast('Self-check added (probes this console over HTTP)', 'ok');
              }}>
                <Globe size={14} /> Add self-check of this console
              </button>
            </form>
            <p className="mt-3 text-[11px] leading-relaxed text-mist-400">Only http(s) URLs are accepted. Private-network targets are reachable from the server, so only add endpoints you own.</p>
          </Section>

          <Section title="Response latency" hint="all real checks, last 60 samples each">
            {real.length ? (
              <AreaChart data={real[0].results.slice(-60).map((r) => r.latencyMs)} height={90} color="#37e39b" formatY={(v) => `${Math.round(v)} ms`} min={0} />
            ) : (
              <div className="text-xs text-mist-400">Add a real check to see its latency history here.</div>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}

function Stat({ label, value, foot, tone = 'cyan' }: { label: string; value: string; foot: string; tone?: 'cyan' | 'green' | 'amber' | 'red' }) {
  const color = { cyan: 'text-neon-cyan', green: 'text-neon-green', amber: 'text-neon-amber', red: 'text-neon-red' }[tone];
  return (
    <div className="panel p-4">
      <div className="cap">{label}</div>
      <div className={`mt-2 font-mono text-2xl ${color}`}>{value}</div>
      <div className="mt-1 text-[11px] text-mist-400">{foot}</div>
    </div>
  );
}
