// Shared domain types for SREAI. Used by the server engine, API routes and the UI.

export type Health = 'healthy' | 'degraded' | 'down';
export type Severity = 'info' | 'warning' | 'critical';
export type IncidentStatus = 'open' | 'acknowledged' | 'investigating' | 'mitigated' | 'resolved';
export type ServiceKind = 'gateway' | 'web' | 'api' | 'worker' | 'db' | 'cache' | 'queue';
export type MetricKey = 'cpu' | 'mem' | 'latency' | 'errorRate' | 'restarts' | 'rps';
export type FaultType = 'cpu' | 'latency' | 'errors' | 'memleak' | 'crash' | 'bad-release' | 'db-slow';
export type PodStatus = 'Running' | 'Pending' | 'CrashLoopBackOff' | 'Terminating';
export type DeployStatus = 'in_progress' | 'succeeded' | 'failed' | 'rolled_back';
export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';

export interface ServiceDef {
  id: string;
  name: string;
  kind: ServiceKind;
  zone: string;
  layer: number; // 0 = data tier, higher = closer to users
  deps: string[];
  version: string;
  replicas: number;
  baseCpu: number;
  baseMem: number;
  baseRps: number;
  baseLatency: number; // p95 ms
  description: string;
}

export interface ServiceMetrics {
  cpu: number;
  mem: number;
  latency: number;
  rps: number;
  errorRate: number; // percent 0-100
}

export interface Service extends ServiceDef, ServiceMetrics {
  health: Health;
  readyPods: number;
  desiredReplicas: number;
  restarts: number;
  previousVersion: string;
  activeFaults: { id: string; type: FaultType; label: string; until: number }[];
  history: ({ t: number } & ServiceMetrics)[];
}

export interface Pod {
  id: string;
  name: string;
  serviceId: string;
  serviceName: string;
  status: PodStatus;
  ready: boolean;
  restarts: number;
  node: string;
  ageSec: number;
  version: string;
}

export interface Deployment {
  id: string;
  serviceId: string;
  serviceName: string;
  fromVersion: string;
  toVersion: string;
  status: DeployStatus;
  startedAt: number;
  finishedAt: number | null;
  actor: string;
  reason: string;
  isRollback: boolean;
}

export interface TimelineEntry {
  ts: number;
  action: string;
  note: string;
  actor: string;
}

export interface IncidentAnalysis {
  summary: string;
  rootServiceId: string | null;
  rootServiceName: string | null;
  confidence: number; // 0-1
  chain: string[];
  evidence: string[];
  recommendations: { text: string; runbookId?: string }[];
  narrative?: string;
  source: string;
  generatedAt: number;
}

export interface Incident {
  id: string;
  seq: number;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  serviceId: string | null;
  serviceName: string;
  source: 'alert' | 'probe' | 'manual';
  ruleId: string | null;
  description: string;
  assignee: string | null;
  createdAt: number;
  updatedAt: number;
  resolvedAt: number | null;
  tags: string[];
  timeline: TimelineEntry[];
  analysis: IncidentAnalysis | null;
}

export interface AlertRule {
  id: string;
  name: string;
  metric: MetricKey;
  op: '>' | '<';
  threshold: number;
  forSamples: number; // consecutive samples (2 s each) before firing
  severity: Severity;
  enabled: boolean;
  createdAt: number;
}

export interface AlertState {
  ruleId: string;
  ruleName: string;
  serviceId: string;
  serviceName: string;
  value: number;
  firing: boolean;
  pending: number;
  severity: Severity;
}

export interface LogLine {
  id: number;
  ts: number;
  level: LogLevel;
  service: string;
  serviceId: string;
  message: string;
}

export interface ProbeResult {
  ts: number;
  ok: boolean;
  status: number | null;
  latencyMs: number;
  error?: string;
}

export interface Probe {
  id: string;
  name: string;
  url: string;
  source: 'http' | 'demo';
  serviceId: string | null;
  method: 'GET' | 'HEAD';
  expectStatus: number;
  timeoutMs: number;
  intervalSec: number;
  enabled: boolean;
  createdAt: number;
  lastCheckedAt: number | null;
  consecutiveFailures: number;
  results: ProbeResult[];
}

export interface RunbookStep {
  title: string;
  command: string;
  risk: 'safe' | 'caution' | 'destructive';
  localCommand?: string; // read-only command eligible for real local execution
}

export interface Runbook {
  id: string;
  name: string;
  description: string;
  severity: Severity;
  builtin: boolean;
  effect: 'restart' | 'rollback' | 'scale-up' | 'clear-faults' | 'none';
  steps: RunbookStep[];
}

export interface ExecutionStep {
  title: string;
  command: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  output: string;
  mode: 'simulated' | 'local';
  durationMs: number | null;
}

export interface RunbookExecution {
  id: string;
  runbookId: string;
  runbookName: string;
  serviceId: string | null;
  serviceName: string;
  status: 'running' | 'succeeded' | 'failed';
  startedAt: number;
  finishedAt: number | null;
  steps: ExecutionStep[];
  summary: string;
}

export interface AuditEntry {
  id: number;
  ts: number;
  actor: string;
  action: string;
  target: string;
  detail: string;
}

export interface SeriesPoint {
  t: number;
  rps: number;
  latency: number;
  errorRate: number;
  cpu: number;
  healthy: number;
  total: number;
}

export interface HostMetrics {
  hostname: string;
  platform: string;
  arch: string;
  cores: number;
  cpuPct: number;
  memPct: number;
  memUsedGb: number;
  memTotalGb: number;
  diskPct: number | null;
  diskUsedGb: number | null;
  diskTotalGb: number | null;
  load: number[];
  uptimeSec: number;
  nodeVersion: string;
  ts: number;
}

export interface Settings {
  autoIncidents: boolean;
  slackEnabled: boolean;
  slackWebhookUrl: string; // stored server-side, masked in responses
  sloTarget: number; // e.g. 99.9
  faultRate: number;
  demoFaultsEnabled: boolean;
}

export interface Forecast {
  serviceId: string;
  serviceName: string;
  metric: 'mem' | 'disk';
  current: number;
  slopePerMin: number;
  minutesToFull: number | null;
  verdict: string;
}

export interface Snapshot {
  ts: number;
  mode: 'demo' | 'live';
  tickCount: number;
  host: HostMetrics | null;
  services: Service[];
  pods: Pod[];
  deployments: Deployment[];
  incidents: Incident[];
  rules: AlertRule[];
  alertStates: AlertState[];
  probes: Probe[];
  runbooks: Runbook[];
  executions: RunbookExecution[];
  series: SeriesPoint[];
  logs: LogLine[];
  audit: AuditEntry[];
  settings: Omit<Settings, 'slackWebhookUrl'> & { slackConfigured: boolean };
  slo: { target: number; availability: number; budgetRemainingPct: number; burnRate: number; windowSamples: number };
  health: { score: number; healthy: number; degraded: number; down: number; total: number };
  forecasts: Forecast[];
  integrations: {
    ai: 'anthropic' | 'openai' | 'rule-based';
    prometheus: boolean;
    slack: boolean;
    localExec: boolean;
    kubernetes: 'simulated' | 'not-configured';
  };
}
