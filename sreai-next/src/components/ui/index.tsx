'use client';

// Shared UI kit: animated numbers, gauges, SVG charts, modals, toggles, skeletons.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

/** Smoothly tweens a number toward `value` (requestAnimationFrame). */
export function CountUp({ value, digits = 0, suffix = '', className = '' }: { value: number | null | undefined; digits?: number; suffix?: string; className?: string }) {
  const [shown, setShown] = useState(value ?? 0);
  const from = useRef(value ?? 0);
  useEffect(() => {
    if (value === null || value === undefined || !Number.isFinite(value)) return;
    const start = from.current;
    const t0 = performance.now();
    let raf = 0;
    const dur = 650;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(start + (value - start) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  if (value === null || value === undefined || !Number.isFinite(value)) return <span className={className}>—</span>;
  return <span className={`num ${className}`}>{shown.toFixed(digits)}{suffix}</span>;
}

/** Circular gauge with animated stroke. `value` is 0–100. */
export function Gauge({ value, color, size = 96, label, sub, stroke = 8 }: { value: number | null; color?: string; size?: number; label?: string; sub?: string; stroke?: number }) {
  const r = (size - stroke) / 2 - 2;
  const c = 2 * Math.PI * r;
  const v = value === null || !Number.isFinite(value) ? 0 : Math.max(0, Math.min(100, value));
  const col = color ?? (v >= 90 ? '#ff5c7c' : v >= 75 ? '#ffc857' : '#35e5ff');
  return (
    <div className="flex flex-col items-center gap-1" style={{ width: size }}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={stroke} />
          <circle
            cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={c - (v / 100) * c}
            style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(.2,.7,.2,1), stroke 400ms', filter: `drop-shadow(0 0 6px ${col}aa)` }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="font-mono text-lg font-semibold leading-none" style={{ color: col }}>
            {value === null ? '—' : <CountUp value={v} />}
            {value !== null && <span className="text-xs text-mist-400">%</span>}
          </div>
        </div>
      </div>
      {label && <div className="cap">{label}</div>}
      {sub && <div className="text-[11px] text-mist-400">{sub}</div>}
    </div>
  );
}

/** Animated area/line chart. Data is re-drawn as new samples arrive. */
export function AreaChart({
  data, height = 120, color = '#35e5ff', min, max, unit = '', labels = true, formatY,
}: {
  data: number[];
  height?: number;
  color?: string;
  min?: number;
  max?: number;
  unit?: string;
  labels?: boolean;
  formatY?: (v: number) => string;
}) {
  const w = 600;
  const h = height;
  const pad = 6;
  const id = useStableId(color);
  if (!data.length) return <div style={{ height }} className="skeleton rounded-xl" />;
  const lo = min ?? Math.min(...data, 0);
  const hi = max ?? Math.max(...data, lo + 1);
  const span = hi - lo || 1;
  const pts = data.map((v, i) => {
    const x = data.length === 1 ? w : (i / (data.length - 1)) * w;
    const y = h - pad - ((v - lo) / span) * (h - pad * 2);
    return [x, Math.max(pad, Math.min(h - pad, y))] as const;
  });
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${w},${h} L0,${h} Z`;
  const last = pts[pts.length - 1];
  const fmt = formatY ?? ((v: number) => `${v.toFixed(v < 10 ? 1 : 0)}${unit}`);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="w-full overflow-visible" style={{ height }}>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1={0} x2={w} y1={h * g} y2={h * g} stroke="rgba(255,255,255,0.05)" strokeDasharray="4 6" />
        ))}
        <path d={area} fill={`url(#${id})`} style={{ transition: 'd 600ms ease' }} />
        <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ filter: `drop-shadow(0 0 4px ${color}88)` }} />
      </svg>
      {labels && (
        <>
          <div className="pointer-events-none absolute right-1 top-0 font-mono text-[11px] text-mist-300">{fmt(data[data.length - 1])}</div>
          <div className="pointer-events-none absolute left-1 top-0 font-mono text-[10px] text-mist-400">{fmt(hi)}</div>
          <div className="pointer-events-none absolute left-1 bottom-0 font-mono text-[10px] text-mist-400">{fmt(lo)}</div>
          <span
            className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ left: `${(last[0] / w) * 100}%`, top: `${(last[1] / h) * 100}%`, background: color, boxShadow: `0 0 10px ${color}` }}
          />
        </>
      )}
    </div>
  );
}

function useStableId(seed: string): string {
  const ref = useRef<string>('');
  if (!ref.current) ref.current = `g${Math.random().toString(36).slice(2, 8)}${seed.replace(/[^a-z0-9]/gi, '')}`;
  return ref.current;
}

/** Tiny bar sparkline; bars are coloured per point (e.g. ok/fail). */
export function BarSpark({ values, colors, height = 36 }: { values: number[]; colors?: string[]; height?: number }) {
  if (!values.length) return <div style={{ height }} className="skeleton rounded" />;
  const max = Math.max(...values, 1);
  return (
    <div className="flex items-end gap-[2px]" style={{ height }}>
      {values.map((v, i) => (
        <div
          key={i}
          className="grow-bar w-[3px] rounded-sm"
          style={{
            height: `${Math.max(8, (v / max) * 100)}%`,
            background: colors?.[i] ?? '#35e5ff',
            opacity: 0.45 + (i / values.length) * 0.55,
            animationDelay: `${i * 6}ms`,
          }}
        />
      ))}
    </div>
  );
}

export function StatusDot({ health, pulse = false }: { health: string; pulse?: boolean }) {
  const color = health === 'healthy' || health === 'up' || health === 'ok' ? '#37e39b' : health === 'degraded' || health === 'warning' ? '#ffc857' : '#ff5c7c';
  return (
    <span className="relative inline-flex h-2.5 w-2.5 shrink-0 items-center justify-center" style={{ color }}>
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
      {pulse && <span className="live-dot absolute inset-0 rounded-full" />}
    </span>
  );
}

export function Modal({ open, onClose, title, children, width = 'max-w-lg' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; width?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-ink-950/70 backdrop-blur-sm fade-in" onClick={onClose} />
      <div className={`panel relative w-full ${width} fade-in p-5 shadow-glow`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="rounded-lg p-1.5 text-mist-400 hover:bg-white/5 hover:text-mist-100" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full border transition duration-300 ${on ? 'border-neon-cyan/50 bg-neon-cyan/20' : 'border-white/10 bg-white/5'}`}
    >
      <span className={`absolute top-0.5 h-[18px] w-[18px] rounded-full transition-all duration-300 ${on ? 'left-[22px] bg-neon-cyan shadow-glow' : 'left-0.5 bg-mist-400'}`} />
    </button>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton rounded-xl ${className}`} />;
}

export function Empty({ title, hint, icon }: { title: string; hint?: string; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      {icon && <div className="mb-1 text-mist-400">{icon}</div>}
      <div className="text-sm font-medium text-mist-200">{title}</div>
      {hint && <div className="max-w-sm text-xs text-mist-400">{hint}</div>}
    </div>
  );
}

export function Section({ title, hint, actions, children, className = '' }: { title: string; hint?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel flex min-w-0 flex-col ${className}`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-mist-100">{title}</h2>
          {hint && <p className="truncate text-[11px] text-mist-400">{hint}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className="min-w-0 flex-1 p-4">{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-mist-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
