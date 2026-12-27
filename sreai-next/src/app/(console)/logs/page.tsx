'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Pause, Play, Sparkles, Trash2 } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { BarSpark, PageHeader, Section, Skeleton } from '@/components/ui';
import { RichText } from '@/components/ui/RichText';
import { clock, levelClass } from '@/lib/client/format';
import type { LogLine } from '@/lib/types';

interface LogPattern { pattern: string; count: number; level: string; services: string[]; sample: string; lastSeen: number }
type Level = '' | 'INFO' | 'WARN' | 'ERROR';

const LEVELS: Level[] = ['', 'INFO', 'WARN', 'ERROR'];

export default function LogsPage() {
  const { state } = useSre();
  const [service, setService] = useState('');
  const [level, setLevel] = useState<Level>('');
  const [q, setQ] = useState('');
  const [live, setLive] = useState(true);
  const [view, setView] = useState<'stream' | 'patterns'>('stream');
  const [lines, setLines] = useState<LogLine[]>([]);
  const [patterns, setPatterns] = useState<LogPattern[]>([]);
  const [explain, setExplain] = useState<{ line: LogLine; text: string; busy: boolean } | null>(null);
  const lastId = useRef(0);
  const box = useRef<HTMLDivElement>(null);

  // Reset buffer when filters change; then tail incrementally with ?since=.
  const fetchLogs = useCallback(async (reset: boolean) => {
    const params = new URLSearchParams({ limit: '300', patterns: view === 'patterns' ? '1' : '0' });
    if (!reset && lastId.current) params.set('since', String(lastId.current));
    if (service) params.set('service', service);
    if (level) params.set('level', level);
    if (q.trim()) params.set('q', q.trim());
    try {
      const res = await fetch(`/api/logs?${params}`, { cache: 'no-store' });
      const data = (await res.json()) as { lines: LogLine[]; latest: number; patterns?: LogPattern[] };
      lastId.current = data.latest;
      if (data.patterns) setPatterns(data.patterns);
      setLines((prev) => (reset ? data.lines : [...prev, ...data.lines]).slice(-800));
    } catch {
      /* transient — next tick retries */
    }
  }, [service, level, q, view]);

  // Filter change → full reload.
  useEffect(() => {
    lastId.current = 0;
    fetchLogs(true);
  }, [fetchLogs]);

  // Live tail.
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => fetchLogs(false), 2000);
    return () => clearInterval(t);
  }, [live, fetchLogs]);

  // Keep the newest line in view while following the stream.
  useEffect(() => {
    if (live && view === 'stream' && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, live, view]);

  const counts = useMemo(() => {
    const c = { INFO: 0, WARN: 0, ERROR: 0, FATAL: 0 } as Record<string, number>;
    for (const l of lines) c[l.level] = (c[l.level] ?? 0) + 1;
    return c;
  }, [lines]);
  const errorSeries = useMemo(() => {
    const buckets = new Array(30).fill(0);
    const now = Date.now();
    for (const l of lines) {
      const age = Math.floor((now - l.ts) / 2000);
      if (age >= 0 && age < 30 && (l.level === 'ERROR' || l.level === 'FATAL')) buckets[29 - age] += 1;
    }
    return buckets;
  }, [lines]);

  const askAi = async (line: LogLine) => {
    setExplain({ line, text: '', busy: true });
    try {
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: `Explain this log line from ${line.service} and suggest the likely root cause and next step: [${line.level}] ${line.message}` }),
      });
      const d = (await res.json()) as { reply?: string };
      setExplain({ line, text: d.reply ?? 'No answer.', busy: false });
    } catch (e) {
      setExplain({ line, text: `Request failed: ${(e as Error).message}`, busy: false });
    }
  };

  return (
    <>
      <PageHeader title="Logs" subtitle="Live tail with filters, incremental updates every 2 s, pattern clustering, and one-click AI explanation of any line." />

      <div className="flex flex-wrap items-center gap-2">
        <select className="select h-9 w-auto py-1.5 text-xs" value={service} onChange={(e) => setService(e.target.value)} aria-label="Service filter">
          <option value="">All services</option>
          {state?.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <div className="flex gap-1" role="radiogroup" aria-label="Minimum level">
          {LEVELS.map((l) => (
            <button key={l || 'all'} className={`chip ${level === l ? 'chip-on' : ''}`} onClick={() => setLevel(l)} role="radio" aria-checked={level === l}>{l || 'ALL'}</button>
          ))}
        </div>
        <input className="input h-9 w-full md:w-64" placeholder="Filter text…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search logs" />
        <div className="ml-auto flex items-center gap-2">
          <div className="flex rounded-xl border border-white/10 p-0.5">
            <button className={`rounded-lg px-3 py-1.5 text-xs ${view === 'stream' ? 'bg-white/10 text-mist-100' : 'text-mist-400'}`} onClick={() => setView('stream')}>Stream</button>
            <button className={`rounded-lg px-3 py-1.5 text-xs ${view === 'patterns' ? 'bg-white/10 text-mist-100' : 'text-mist-400'}`} onClick={() => setView('patterns')}>Patterns</button>
          </div>
          <button className={live ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'} onClick={() => setLive((v) => !v)}>
            {live ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Live</>}
          </button>
          <button className="btn-ghost btn-sm" onClick={() => { setLines([]); }} aria-label="Clear view"><Trash2 size={14} /></button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {(['INFO', 'WARN', 'ERROR', 'FATAL'] as const).map((k) => (
          <div key={k} className="panel p-3">
            <div className={`cap ${levelClass(k)}`}>{k}</div>
            <div className="font-mono text-xl">{counts[k] ?? 0}</div>
          </div>
        ))}
        <div className="panel p-3">
          <div className="cap">Errors / 2s (last min)</div>
          <div className="mt-1"><BarSpark values={errorSeries} colors={errorSeries.map(() => '#ff5c7c')} height={28} /></div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section className="xl:col-span-2" title={view === 'stream' ? 'Log stream' : 'Clustered patterns'} hint={view === 'stream' ? `${lines.length} lines in buffer · click a line to explain it with AI` : 'similar messages grouped by normalised template'}>
          {view === 'stream' ? (
            <div ref={box} className="scroll-thin h-[520px] overflow-y-auto rounded-xl border border-white/[0.05] bg-ink-950/70 p-3 font-mono text-[12px] leading-relaxed">
              {!state && <Skeleton className="h-40" />}
              {lines.map((l) => (
                <button
                  key={l.id}
                  onClick={() => askAi(l)}
                  className="block w-full rounded px-1 text-left transition hover:bg-white/[0.05]"
                >
                  <span className="text-mist-400">{clock(l.ts)}</span>{' '}
                  <span className={`inline-block w-11 font-semibold ${levelClass(l.level)}`}>{l.level}</span>{' '}
                  <span className="text-neon-violet">{l.service}</span>{' '}
                  <span className="text-mist-200">{l.message}</span>
                </button>
              ))}
              {!lines.length && <div className="py-10 text-center text-mist-400">No log lines match. Clear the filters or wait for the next sample.</div>}
            </div>
          ) : (
            <ul className="flex max-h-[520px] flex-col gap-2 overflow-y-auto scroll-thin">
              {patterns.map((p) => (
                <li key={p.pattern} className="fade-in rounded-xl border border-white/[0.05] bg-ink-900/50 p-3">
                  <div className="flex items-center gap-2">
                    <span className={`pill-${p.level === 'ERROR' || p.level === 'FATAL' ? 'red' : p.level === 'WARN' ? 'amber' : 'cyan'}`}>{p.level}</span>
                    <span className="num text-sm font-semibold">×{p.count}</span>
                    <span className="ml-auto text-[11px] text-mist-400">{p.services.join(', ')}</span>
                  </div>
                  <div className="mt-2 break-all font-mono text-[12px] text-mist-200">{p.sample}</div>
                  <div className="mt-1 break-all font-mono text-[10px] text-mist-400">template: {p.pattern}</div>
                </li>
              ))}
              {!patterns.length && <div className="py-10 text-center text-mist-400">No patterns yet.</div>}
            </ul>
          )}
        </Section>

        <Section title="AI explanation" hint="click any log line in the stream">
          {explain ? (
            <div className="flex flex-col gap-3 fade-in">
              <div className="rounded-xl bg-ink-900/60 p-3 font-mono text-[11px] text-mist-300">[{explain.line.level}] {explain.line.service}: {explain.line.message}</div>
              {explain.busy ? (
                <div className="flex items-center gap-2 text-sm text-mist-400"><Sparkles size={14} className="animate-pulse text-neon-violet" /> Thinking…</div>
              ) : (
                <RichText text={explain.text} />
              )}
              <button className="btn-ghost btn-sm self-start" onClick={() => setExplain(null)}>Clear</button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 py-10 text-center text-mist-400">
              <Bot size={28} />
              <div className="text-sm">Click a log line to get a plain-English explanation and a suggested next step.</div>
            </div>
          )}
        </Section>
      </div>
    </>
  );
}
