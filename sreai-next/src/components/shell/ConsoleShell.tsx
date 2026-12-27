'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Activity, AlertTriangle, BellRing, Bot, Boxes, Command, LayoutDashboard, Network, Rocket, ScrollText, Search, Settings, ShieldCheck, BookOpen, CheckCircle2, XCircle, Info,
} from 'lucide-react';
import { SreProvider, useSre } from '@/components/providers/SreProvider';
import { StatusDot, CountUp } from '@/components/ui';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/infrastructure', label: 'Infrastructure', icon: Network },
  { href: '/incidents', label: 'Incidents', icon: AlertTriangle, badge: 'incidents' as const },
  { href: '/alerts', label: 'Alert rules', icon: BellRing },
  { href: '/logs', label: 'Logs', icon: ScrollText },
  { href: '/uptime', label: 'Uptime', icon: Activity },
  { href: '/deployments', label: 'Deployments', icon: Rocket },
  { href: '/workloads', label: 'Pods & scaling', icon: Boxes },
  { href: '/runbooks', label: 'Runbooks', icon: BookOpen },
  { href: '/assistant', label: 'AI assistant', icon: Bot },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

export function ConsoleShell({ children }: { children: ReactNode }) {
  return (
    <SreProvider>
      <Frame>{children}</Frame>
    </SreProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex min-h-screen flex-col">
      <Topbar onSearch={() => setPaletteOpen(true)} />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1 px-4 pb-16 pt-6 lg:px-8">
          <div className="page-enter mx-auto flex max-w-[1500px] flex-col gap-6">{children}</div>
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <Toaster />
    </div>
  );
}

function Topbar({ onSearch }: { onSearch: () => void }) {
  const { state, lastOkAt, error } = useSre();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const online = now - lastOkAt < 6000 && !error;
  const score = state?.health.score ?? 0;
  const scoreColor = score >= 80 ? 'text-neon-green' : score >= 50 ? 'text-neon-amber' : 'text-neon-red';
  return (
    <header className="sticky top-0 z-40 flex items-center gap-4 border-b border-white/[0.06] bg-ink-950/80 px-4 py-3 backdrop-blur-xl lg:px-8">
      <Link href="/dashboard" className="flex items-center gap-2.5">
        <span className="relative grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-neon-cyan to-neon-violet shadow-glow">
          <ShieldCheck size={18} className="text-ink-950" />
        </span>
        <span className="text-lg font-semibold tracking-tight">SRE<span className="text-neon-cyan">AI</span></span>
      </Link>
      <span className="pill-violet hidden sm:inline-flex">Demo fleet</span>
      <span className="pill-green hidden md:inline-flex">Real host + probes</span>

      <button onClick={onSearch} className="btn-ghost ml-auto hidden h-9 w-full max-w-xs justify-start text-mist-400 md:flex">
        <Search size={15} /> <span className="flex-1 text-left text-xs">Search or run an action</span>
        <kbd className="rounded-md border border-white/10 px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
      </button>
      <button onClick={onSearch} aria-label="Command palette" className="btn-ghost btn-sm md:hidden"><Command size={16} /></button>

      <div className="hidden items-center gap-2 text-xs lg:flex" title="Overall health score">
        <span className="cap">Health</span>
        <span className={`font-mono text-base font-semibold ${scoreColor}`}><CountUp value={state ? score : null} /></span>
      </div>
      <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs" aria-live="polite">
        <StatusDot health={online ? 'healthy' : 'down'} pulse={online} />
        <span className={online ? 'text-neon-green' : 'text-neon-red'}>{online ? 'Live' : error ? 'Disconnected' : 'Connecting…'}</span>
        <span className="hidden font-mono text-mist-400 xl:inline">{state ? `tick ${state.tickCount}` : ''}</span>
      </div>
    </header>
  );
}

function Sidebar() {
  const pathname = usePathname();
  const { state } = useSre();
  const openIncidents = state?.incidents.filter((i) => !['resolved', 'mitigated'].includes(i.status)).length ?? 0;
  const critical = state?.incidents.filter((i) => !['resolved', 'mitigated'].includes(i.status) && i.severity === 'critical').length ?? 0;
  const aiLabel = state?.integrations.ai ?? 'rule-based';

  return (
    <aside className="sticky top-[61px] hidden h-[calc(100vh-61px)] w-60 shrink-0 flex-col gap-1 overflow-y-auto border-r border-white/[0.06] p-3 scroll-thin md:flex">
      <nav className="flex flex-col gap-0.5" aria-label="Main">
        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + '/');
          const Icon = item.icon;
          const badge = 'badge' in item && item.badge === 'incidents' ? openIncidents : 0;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition duration-200 ${active ? 'bg-white/[0.07] text-mist-100' : 'text-mist-300 hover:bg-white/[0.04] hover:text-mist-100'}`}
            >
              {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-neon-cyan shadow-glow" />}
              <Icon size={17} className={active ? 'text-neon-cyan' : 'text-mist-400 group-hover:text-mist-200'} />
              <span className="flex-1">{item.label}</span>
              {badge > 0 && (
                <span className={`num rounded-full px-1.5 text-[10px] font-semibold ${critical ? 'bg-neon-red/20 text-neon-red' : 'bg-neon-amber/20 text-neon-amber'}`}>{badge}</span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto rounded-xl border border-white/[0.06] bg-ink-900/60 p-3 text-[11px] leading-relaxed text-mist-400">
        <div className="mb-1 flex items-center gap-1.5 text-mist-300"><Info size={12} /> Data sources</div>
        <div>Services: <span className="text-neon-violet">simulated (demo)</span></div>
        <div>Host metrics: <span className="text-neon-green">real</span></div>
        <div>HTTP uptime checks: <span className="text-neon-green">real</span></div>
        <div>AI: <span className="text-neon-cyan">{aiLabel}</span></div>
      </div>
    </aside>
  );
}

function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { call, toast, state } = useSre();
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);

  const actions = useMemo(() => {
    const nav = NAV.map((n) => ({ id: n.href, label: `Go to ${n.label}`, run: () => router.push(n.href) }));
    const extra = [
      { id: 'new-incident', label: 'Create incident…', run: () => router.push('/incidents?new=1') },
      { id: 'ask-ai', label: 'Ask the AI assistant', run: () => router.push('/assistant') },
      {
        id: 'host-check', label: 'Run host health check (real)', run: async () => {
          const rb = state?.runbooks.find((r) => r.id === 'rb-host-health');
          if (rb) await call('POST', `/api/runbooks/${rb.id}/run`, { serviceId: null });
          router.push('/runbooks');
        },
      },
      {
        id: 'chaos-random', label: 'Inject a latency fault on checkout-api (chaos drill)', run: async () => {
          await call('POST', '/api/services/checkout-api/chaos', { type: 'latency' });
          toast('Latency fault injected on checkout-api', 'info');
          router.push('/infrastructure');
        },
      },
      {
        id: 'reset', label: 'Reset demo fleet', run: async () => {
          if (confirm('Reset the simulated fleet, incidents and history?')) await call('POST', '/api/settings');
        },
      },
    ];
    return [...nav, ...extra];
  }, [router, call, toast, state?.runbooks]);

  const filtered = actions.filter((a) => a.label.toLowerCase().includes(q.toLowerCase()));

  useEffect(() => {
    if (open) {
      setQ('');
      setIdx(0);
    }
  }, [open]);

  if (!open) return null;
  const run = (i: number) => {
    const a = filtered[i];
    if (!a) return;
    onClose();
    void a.run();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[15vh]" role="dialog" aria-modal="true" aria-label="Command palette">
      <div className="absolute inset-0 bg-ink-950/70 backdrop-blur-sm fade-in" onClick={onClose} />
      <div className="panel relative w-full max-w-lg overflow-hidden fade-in shadow-glow">
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
          <Search size={16} className="text-mist-400" />
          <input
            autoFocus
            className="w-full bg-transparent text-sm text-mist-100 placeholder:text-mist-400 focus:outline-none"
            placeholder="Type a page or action…"
            value={q}
            onChange={(e) => { setQ(e.target.value); setIdx(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(filtered.length - 1, i + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
              if (e.key === 'Enter') { e.preventDefault(); run(idx); }
              if (e.key === 'Escape') onClose();
            }}
            aria-label="Search actions"
          />
        </div>
        <ul className="scroll-thin max-h-80 overflow-y-auto p-2">
          {filtered.map((a, i) => (
            <li key={a.id}>
              <button
                onMouseEnter={() => setIdx(i)}
                onClick={() => run(i)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition ${i === idx ? 'bg-white/[0.07] text-mist-100' : 'text-mist-300'}`}
              >
                <span>{a.label}</span>
                {i === idx && <kbd className="font-mono text-[10px] text-mist-400">↵</kbd>}
              </button>
            </li>
          ))}
          {!filtered.length && <li className="px-3 py-6 text-center text-sm text-mist-400">No matching actions</li>}
        </ul>
      </div>
    </div>
  );
}

function Toaster() {
  const { toasts, dismissToast } = useSre();
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-80 flex-col gap-2" aria-live="polite">
      {toasts.map((t) => {
        const Icon = t.kind === 'ok' ? CheckCircle2 : t.kind === 'error' ? XCircle : Info;
        const color = t.kind === 'ok' ? 'text-neon-green' : t.kind === 'error' ? 'text-neon-red' : 'text-neon-cyan';
        return (
          <button
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className="panel pointer-events-auto flex items-start gap-3 p-3 text-left text-sm shadow-glow fade-in"
          >
            <Icon size={18} className={`mt-0.5 shrink-0 ${color}`} />
            <span className="text-mist-200">{t.text}</span>
          </button>
        );
      })}
    </div>
  );
}

