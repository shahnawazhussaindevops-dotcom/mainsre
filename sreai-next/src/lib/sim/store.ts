// Process-wide singleton state. Stored on globalThis so it survives Next.js
// hot reloads and is shared by every API route handler in the same process.
import { randomUUID } from 'node:crypto';
import type {
  AlertRule, AlertState, AuditEntry, Deployment, FaultType, Incident, IncidentStatus, LogLine, Pod,
  Probe, RunbookExecution, SeriesPoint, Service, Settings, Severity, Runbook,
} from '@/lib/types';
import { SERVICE_DEFS, DEFAULT_RULES } from './catalog';
import { notifyIncident } from '@/lib/notify';

export interface StoredPod extends Pod {
  startedAt: number;
  readyAt: number;
  restartingUntil: number;
}

export interface Fault {
  id: string;
  serviceId: string;
  type: FaultType;
  label: string;
  until: number;
  startedAt: number;
  source: 'random' | 'chaos' | 'deploy';
}

export interface Store {
  seq: number;
  auditSeq: number;
  logSeq: number;
  tickCount: number;
  lastTick: number;
  services: Service[];
  pods: StoredPod[];
  deployments: Deployment[];
  faults: Fault[];
  incidents: Incident[];
  rules: AlertRule[];
  ruleCounters: Record<string, number>;
  firing: Record<string, boolean>;
  alertStates: AlertState[];
  probes: Probe[];
  customRunbooks: Runbook[];
  executions: RunbookExecution[];
  logs: LogLine[];
  series: SeriesPoint[];
  audit: AuditEntry[];
  settings: Settings;
  probeLoopStarted: boolean;
  hostHistory: { t: number; mem: number; disk: number | null }[];
}

const KEY = '__sreaiStore';

function defaultSettings(): Settings {
  return {
    autoIncidents: true,
    slackEnabled: true,
    slackWebhookUrl: process.env.SLACK_WEBHOOK_URL?.trim() || '',
    sloTarget: 99.9,
    faultRate: Math.min(0.2, Math.max(0, Number(process.env.SREAI_FAULT_RATE) || 0.02)),
    demoFaultsEnabled: true,
  };
}

function freshServices(): Service[] {
  return SERVICE_DEFS.map((d) => ({
    ...d,
    cpu: d.baseCpu,
    mem: d.baseMem,
    latency: d.baseLatency,
    rps: d.baseRps,
    errorRate: 0.15,
    health: 'healthy' as const,
    readyPods: 0,
    desiredReplicas: d.replicas,
    restarts: 0,
    previousVersion: d.version,
    activeFaults: [],
    history: [],
  }));
}

function createStore(): Store {
  const now = Date.now();
  const probes: Probe[] = [
    demoProbe('Storefront (edge-gateway)', 'edge-gateway', now),
    demoProbe('Checkout API', 'checkout-api', now),
    demoProbe('Auth API', 'auth-api', now),
    demoProbe('Search API', 'search-api', now),
  ];
  return {
    seq: 0,
    auditSeq: 0,
    logSeq: 0,
    tickCount: 0,
    lastTick: 0,
    services: freshServices(),
    pods: [],
    deployments: [],
    faults: [],
    incidents: [],
    rules: DEFAULT_RULES.map((r) => ({ ...r, createdAt: now })),
    ruleCounters: {},
    firing: {},
    alertStates: [],
    probes,
    customRunbooks: [],
    executions: [],
    logs: [],
    series: [],
    audit: [],
    settings: defaultSettings(),
    probeLoopStarted: false,
    hostHistory: [],
  };
}

function demoProbe(name: string, serviceId: string, now: number): Probe {
  return {
    id: 'demo-' + serviceId,
    name,
    url: `demo://${serviceId}/`,
    source: 'demo',
    serviceId,
    method: 'GET',
    expectStatus: 200,
    timeoutMs: 3000,
    intervalSec: 2,
    enabled: true,
    createdAt: now,
    lastCheckedAt: null,
    consecutiveFailures: 0,
    results: [],
  };
}

export function getStore(): Store {
  const g = globalThis as unknown as Record<string, Store | undefined>;
  if (!g[KEY]) g[KEY] = createStore();
  return g[KEY]!;
}

/** Reset the whole demo universe (used by "Reset demo" in Settings). */
export function resetStore(): void {
  const g = globalThis as unknown as Record<string, Store | undefined>;
  const keepLoop = g[KEY]?.probeLoopStarted ?? false;
  g[KEY] = createStore();
  g[KEY]!.probeLoopStarted = keepLoop;
}

export function nextId(prefix = ''): string {
  return prefix + randomUUID().slice(0, 8);
}

export function audit(actor: string, action: string, target: string, detail = ''): void {
  const s = getStore();
  s.audit.unshift({ id: ++s.auditSeq, ts: Date.now(), actor, action, target, detail });
  if (s.audit.length > 300) s.audit.length = 300;
}

export function addLog(serviceId: string, level: LogLine['level'], message: string, ts: number): void {
  const s = getStore();
  const svc = s.services.find((x) => x.id === serviceId);
  s.logs.push({ id: ++s.logSeq, ts, level, service: svc?.name ?? serviceId, serviceId, message });
  if (s.logs.length > 900) s.logs.splice(0, s.logs.length - 900);
}

export interface NewIncident {
  title: string;
  severity: Severity;
  serviceId?: string | null;
  source: Incident['source'];
  ruleId?: string | null;
  description?: string;
  tags?: string[];
  actor?: string;
}

export function createIncident(input: NewIncident): Incident {
  const s = getStore();
  const now = Date.now();
  const svc = s.services.find((x) => x.id === input.serviceId);
  const actor = input.actor ?? (input.source === 'manual' ? 'user' : 'system');
  const incident: Incident = {
    id: nextId('inc-'),
    seq: ++s.seq,
    title: input.title,
    severity: input.severity,
    status: 'open',
    serviceId: svc?.id ?? null,
    serviceName: svc?.name ?? 'fleet-wide',
    source: input.source,
    ruleId: input.ruleId ?? null,
    description: input.description ?? '',
    assignee: null,
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
    tags: input.tags ?? [],
    timeline: [{ ts: now, action: 'created', note: `Incident opened (${input.source})`, actor }],
    analysis: null,
  };
  s.incidents.unshift(incident);
  if (s.incidents.length > 300) s.incidents.length = 300;
  audit(actor, 'incident.create', incident.title, input.severity);
  void notifyIncident(incident, 'opened');
  return incident;
}

export function setIncidentStatus(inc: Incident, status: IncidentStatus, note: string, actor: string): void {
  const now = Date.now();
  const old = inc.status;
  inc.status = status;
  inc.updatedAt = now;
  if (status === 'resolved') inc.resolvedAt = now;
  inc.timeline.push({ ts: now, action: 'status', note: note || `Status ${old} → ${status}`, actor });
  if (status === 'resolved') void notifyIncident(inc, 'resolved');
}
