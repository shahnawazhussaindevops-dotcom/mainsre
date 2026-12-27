'use client';

import { useEffect, useMemo, useState } from 'react';
import { Brain, Download, Play, Trash2, UserRound } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { Empty, Modal, PageHeader, Skeleton, StatusDot } from '@/components/ui';
import { RichText } from '@/components/ui/RichText';
import { ago, dateTime, severityPill, statusPill } from '@/lib/client/format';
import type { Incident, IncidentStatus } from '@/lib/types';

const STATUSES: IncidentStatus[] = ['open', 'acknowledged', 'investigating', 'mitigated', 'resolved'];

export default function IncidentsPage() {
  const { state, call, toast } = useSre();
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [sevFilter, setSevFilter] = useState<string>('');
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('new')) setCreateOpen(true);
    if (params.get('id')) setSelectedId(params.get('id'));
  }, []);

  const incidents = state?.incidents ?? [];
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return incidents.filter((i) => {
      if (statusFilter && i.status !== statusFilter) return false;
      if (sevFilter && i.severity !== sevFilter) return false;
      if (term && !`${i.title} ${i.serviceName} ${i.tags.join(' ')}`.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [incidents, statusFilter, sevFilter, q]);

  const selected = incidents.find((i) => i.id === (selectedId ?? rows[0]?.id)) ?? null;
  const openCount = incidents.filter((i) => !['resolved', 'mitigated'].includes(i.status)).length;

  if (!state) return <><PageHeader title="Incidents" /><Skeleton className="h-96" /></>;

  return (
    <>
      <PageHeader
        title="Incidents"
        subtitle="Alerts open incidents automatically. Work them through acknowledge → investigate → mitigate → resolve, and use Analyze for a dependency-aware root cause."
        actions={
          <>
            <button className="btn-ghost btn-sm" onClick={async () => {
              const r = await call<{ removed: number }>('DELETE', '/api/incidents');
              if (r) toast(`Removed ${r.removed} resolved incident(s)`, 'ok');
            }}>Clear resolved</button>
            <button className="btn-primary btn-sm" onClick={() => setCreateOpen(true)}>+ New incident</button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <span className="pill-red">{openCount} open</span>
        <div className="mx-2 h-5 w-px bg-white/10" />
        <button className={`chip ${!statusFilter ? 'chip-on' : ''}`} onClick={() => setStatusFilter('')}>All</button>
        {STATUSES.map((s) => (
          <button key={s} className={`chip ${statusFilter === s ? 'chip-on' : ''}`} onClick={() => setStatusFilter(statusFilter === s ? '' : s)}>{s}</button>
        ))}
        <select className="select ml-auto h-9 w-auto py-1.5 text-xs" value={sevFilter} onChange={(e) => setSevFilter(e.target.value)} aria-label="Severity">
          <option value="">All severities</option>
          <option value="critical">Critical</option>
          <option value="warning">Warning</option>
          <option value="info">Info</option>
        </select>
        <input className="input h-9 w-full sm:w-56" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search incidents" />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <div className="scroll-thin flex max-h-[calc(100vh-260px)] flex-col gap-2 overflow-y-auto pr-1 xl:col-span-2">
          {rows.map((i) => (
            <button
              key={i.id}
              onClick={() => setSelectedId(i.id)}
              className={`panel-hover fade-in flex w-full flex-col gap-2 rounded-2xl p-4 text-left ${selected?.id === i.id ? 'border-neon-cyan/40 bg-neon-cyan/[0.04]' : ''}`}
            >
              <div className="flex items-center gap-2">
                <span className={severityPill(i.severity)}>{i.severity}</span>
                <span className={statusPill(i.status)}>{i.status}</span>
                <span className="ml-auto text-[11px] text-mist-400">{ago(i.createdAt)}</span>
              </div>
              <div className="text-sm font-medium text-mist-100">{i.title}</div>
              <div className="flex items-center gap-2 text-[11px] text-mist-400">
                <StatusDot health={i.status === 'resolved' ? 'healthy' : i.severity === 'critical' ? 'down' : 'degraded'} />
                <span>{i.serviceName}</span>
                <span>· {i.source}</span>
                {i.assignee && <span>· {i.assignee}</span>}
              </div>
            </button>
          ))}
          {!rows.length && <Empty title={incidents.length ? 'No incidents match these filters' : 'No incidents yet'} hint="Incidents open automatically when an alert rule fires or an uptime check fails." />}
        </div>

        <div className="xl:col-span-3">
          {selected ? (
            <IncidentDetail key={selected.id} incident={selected} />
          ) : (
            <Empty title="Select an incident" hint="Its timeline, root cause and actions appear here." />
          )}
        </div>
      </div>

      <CreateIncident open={createOpen} onClose={() => setCreateOpen(false)} />
    </>
  );
}

function IncidentDetail({ incident }: { incident: Incident }) {
  const { state, call, toast } = useSre();
  const [note, setNote] = useState('');
  const [assignee, setAssignee] = useState(incident.assignee ?? '');
  const [analyzing, setAnalyzing] = useState(false);
  const a = incident.analysis;

  const setStatus = (status: IncidentStatus) => call('PATCH', `/api/incidents/${incident.id}`, { status });

  return (
    <div className="panel fade-in flex flex-col gap-5 p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={severityPill(incident.severity)}>{incident.severity}</span>
            <span className={statusPill(incident.status)}>{incident.status}</span>
            <span className="pill-mute">{incident.source}</span>
          </div>
          <h2 className="mt-2 text-lg font-semibold">{incident.title}</h2>
          <p className="mt-1 text-xs text-mist-400">Opened {dateTime(incident.createdAt)} · {incident.serviceName}{incident.resolvedAt ? ` · resolved ${dateTime(incident.resolvedAt)}` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn-ghost btn-sm" href={`/api/incidents/${incident.id}/report`} download><Download size={14} /> Report</a>
          <button className="btn-danger btn-sm" onClick={async () => {
            if (!confirm('Delete this incident permanently?')) return;
            const r = await call('DELETE', `/api/incidents/${incident.id}`);
            if (r !== undefined) toast('Incident deleted', 'ok');
          }}><Trash2 size={14} /></button>
        </div>
      </div>

      {incident.description && <p className="rounded-xl bg-ink-900/60 p-3 text-sm text-mist-300">{incident.description}</p>}

      {/* Workflow */}
      <div>
        <div className="cap mb-2">Workflow</div>
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <button key={s} disabled={incident.status === s} onClick={() => setStatus(s)} className={`chip ${incident.status === s ? 'chip-on' : ''}`}>
              {s === 'resolved' ? '✓ ' : ''}{s}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="cap mb-1 block" htmlFor="assignee">Assignee</label>
          <div className="flex gap-2">
            <input id="assignee" className="input" placeholder="on-call engineer" value={assignee} onChange={(e) => setAssignee(e.target.value)} />
            <button className="btn-ghost btn-sm" onClick={() => call('PATCH', `/api/incidents/${incident.id}`, { assignee: assignee || null })}><UserRound size={14} /></button>
          </div>
        </div>
        <div>
          <label className="cap mb-1 block" htmlFor="sev">Severity</label>
          <select id="sev" className="select" value={incident.severity} onChange={(e) => call('PATCH', `/api/incidents/${incident.id}`, { severity: e.target.value })}>
            <option value="critical">Critical</option>
            <option value="warning">Warning</option>
            <option value="info">Info</option>
          </select>
        </div>
      </div>

      {/* Root cause */}
      <div className="rounded-2xl border border-white/[0.06] bg-gradient-to-br from-neon-cyan/[0.04] to-neon-violet/[0.05] p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Brain size={16} className="text-neon-violet" />
          <span className="text-sm font-semibold">Root-cause analysis</span>
          <button
            className="btn-primary btn-sm ml-auto"
            disabled={analyzing}
            onClick={async () => {
              setAnalyzing(true);
              const r = await call('POST', `/api/incidents/${incident.id}/analyze`);
              setAnalyzing(false);
              if (r) toast('Analysis complete', 'ok');
            }}
          >
            {analyzing ? 'Analyzing…' : a ? 'Re-analyze' : 'Analyze'}
          </button>
        </div>
        {analyzing && !a && <div className="flex flex-col gap-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-16" /></div>}
        {a ? (
          <div className="fade-in flex flex-col gap-4">
            <RichText text={a.summary} />
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="pill-violet">confidence {Math.round(a.confidence * 100)}%</span>
              {a.chain.map((c, i) => (
                <span key={c} className="chip">{i > 0 && <span className="text-mist-400">→</span>}{c}</span>
              ))}
            </div>
            {a.narrative && <div className="rounded-xl bg-ink-900/60 p-3 text-sm text-mist-300">{a.narrative}</div>}
            <div>
              <div className="cap mb-1">Evidence</div>
              <ul className="flex flex-col gap-1 font-mono text-[11px] text-mist-300">
                {a.evidence.map((e, i) => <li key={i} className="fade-in" style={{ animationDelay: `${i * 60}ms` }}>• {e}</li>)}
              </ul>
            </div>
            <div>
              <div className="cap mb-2">Recommended actions</div>
              <ul className="flex flex-col gap-2">
                {a.recommendations.map((r, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.05] bg-ink-900/50 p-3 text-sm">
                    <span className="min-w-0 flex-1 text-mist-200">{r.text}</span>
                    {r.runbookId && (
                      <button
                        className="btn-ghost btn-sm"
                        onClick={async () => {
                          const r2 = await call<{ id: string }>('POST', `/api/runbooks/${r.runbookId}/run`, { serviceId: a.rootServiceId });
                          if (r2) toast('Runbook started — follow progress on the Runbooks page', 'ok');
                        }}
                      >
                        <Play size={13} /> Run runbook
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div className="text-[11px] text-mist-400">Generated {ago(a.generatedAt)} · source {a.source}</div>
          </div>
        ) : (
          !analyzing && <div className="text-sm text-mist-400">Run analysis to trace the failure through the dependency graph and correlate it with recent releases.</div>
        )}
      </div>

      {/* Note */}
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!note.trim()) return;
          await call('PATCH', `/api/incidents/${incident.id}`, { note });
          setNote('');
        }}
      >
        <input className="input" placeholder="Add a note to the timeline…" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
        <button className="btn-ghost btn-sm" type="submit">Add</button>
      </form>

      {/* Timeline */}
      <div>
        <div className="cap mb-2">Timeline</div>
        <ol className="relative ml-2 flex flex-col gap-3 border-l border-white/10 pl-5">
          {[...incident.timeline].reverse().map((t, i) => (
            <li key={i} className="relative fade-in">
              <span className="absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full bg-neon-cyan shadow-glow" />
              <div className="text-sm text-mist-200">{t.note}</div>
              <div className="font-mono text-[11px] text-mist-400">{dateTime(t.ts)} · {t.actor} · {t.action}</div>
            </li>
          ))}
        </ol>
      </div>
      <div className="text-[11px] text-mist-400">{state ? `Last updated ${ago(incident.updatedAt)}` : ''}</div>
    </div>
  );
}

function CreateIncident({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, call, toast } = useSre();
  const [title, setTitle] = useState('');
  const [severity, setSeverity] = useState('warning');
  const [serviceId, setServiceId] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <Modal open={open} onClose={onClose} title="Create incident">
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await call('POST', '/api/incidents', { title, severity, serviceId: serviceId || null, description, tags: tags.split(',').map((t) => t.trim()).filter(Boolean) });
          setBusy(false);
          if (r) {
            toast('Incident created', 'ok');
            setTitle(''); setDescription(''); setTags('');
            onClose();
          }
        }}
      >
        <label className="flex flex-col gap-1 text-xs text-mist-300">Title
          <input className="input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Checkout errors elevated in eu-west-1a" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs text-mist-300">Severity
            <select className="select" value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Info</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-mist-300">Service
            <select className="select" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              <option value="">Fleet-wide</option>
              {state?.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        </div>
        <label className="flex flex-col gap-1 text-xs text-mist-300">Description
          <textarea className="textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What are customers seeing?" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-mist-300">Tags (comma separated)
          <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="customer-impact, payments" />
        </label>
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create incident'}</button>
        </div>
      </form>
    </Modal>
  );
}
