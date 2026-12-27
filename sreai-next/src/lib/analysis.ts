// Analysis engines: root-cause analysis over the dependency graph, capacity
// forecasting (least-squares trend) and log pattern clustering.
import type { Forecast, Incident, IncidentAnalysis, LogLine, Service } from '@/lib/types';
import { getStore } from '@/lib/sim/store';
import { linearForecast, normalizeLogLine } from '@/lib/pure';
export { linearForecast, normalizeLogLine };

// ─────────────────────────── root cause ───────────────────────────

export function isAnomalous(svc: Service): boolean {
  return (
    svc.health !== 'healthy' ||
    svc.activeFaults.length > 0 ||
    svc.errorRate > 1 ||
    svc.cpu > 85 ||
    svc.mem > 90 ||
    svc.latency > svc.baseLatency * 2.5
  );
}

function anomalyScore(svc: Service): number {
  return (
    Math.max(0, svc.errorRate - 0.2) * 3 +
    Math.max(0, svc.cpu - 70) / 5 +
    Math.max(0, svc.mem - 85) / 3 +
    Math.max(0, svc.latency / svc.baseLatency - 1.5) * 2 +
    svc.activeFaults.length * 4 +
    (svc.readyPods < svc.desiredReplicas ? 2 : 0)
  );
}

/** Walk downstream from the affected service through anomalous dependencies to find the deepest cause. */
export function rootCauseFrom(startId: string): { root: Service | null; chain: Service[]; anomalous: Service[] } {
  const s = getStore();
  const byId = new Map(s.services.map((x) => [x.id, x]));
  const start = byId.get(startId);
  if (!start) return { root: null, chain: [], anomalous: [] };

  // BFS over dependencies, staying within anomalous nodes.
  const visited = new Map<string, string | null>([[start.id, null]]);
  const queue = [start.id];
  const anomalous: Service[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    const svc = byId.get(id)!;
    if (isAnomalous(svc)) anomalous.push(svc);
    for (const dep of svc.deps) {
      const d = byId.get(dep);
      if (!d || visited.has(dep) || !isAnomalous(d)) continue;
      visited.set(dep, id);
      queue.push(dep);
    }
  }
  if (!anomalous.length) return { root: start, chain: [start], anomalous: [] };

  // Root = anomalous node with no anomalous dependencies (a "sink" of the failure), highest score.
  const roots = anomalous.filter((svc) => !svc.deps.some((d) => byId.get(d) && isAnomalous(byId.get(d)!)));
  const root = (roots.length ? roots : anomalous).sort((a, b) => anomalyScore(b) - anomalyScore(a))[0];

  // Chain from start to root following the BFS parents.
  const chain: Service[] = [];
  let cur: string | null | undefined = root.id;
  while (cur) {
    chain.unshift(byId.get(cur)!);
    cur = visited.get(cur) ?? null;
  }
  return { root, chain, anomalous };
}

function faultToRunbook(type: string): { text: string; runbookId?: string } | null {
  switch (type) {
    case 'crash':
      return { text: 'Crash loop detected — inspect the config diff of the last rollout, then restart the affected pods.', runbookId: 'rb-restart' };
    case 'memleak':
      return { text: 'Heap growing without release — capture a heap profile, then restart to reclaim memory and ship a fix.', runbookId: 'rb-restart' };
    case 'bad-release':
      return { text: 'Regression started right after a release — roll back to the previous version while the fix is prepared.', runbookId: 'rb-rollback' };
    case 'cpu':
      return { text: 'CPU saturated — scale out one replica to absorb load while the noisy neighbour is identified.', runbookId: 'rb-scale-up' };
    case 'db-slow':
      return { text: 'Database lock contention — check long-running and idle-in-transaction sessions.', runbookId: 'rb-db-connections' };
    case 'latency':
    case 'errors':
      return { text: 'Downstream timeouts or handler exceptions — check upstream health and recent error logs.' };
    default:
      return null;
  }
}

/** Full RCA for an incident. Deterministic and explainable: every claim is backed by evidence. */
export function analyzeIncident(inc: Incident): IncidentAnalysis {
  const s = getStore();
  const now = Date.now();
  const start = inc.serviceId
    ? s.services.find((x) => x.id === inc.serviceId)
    : [...s.services].sort((a, b) => anomalyScore(b) - anomalyScore(a))[0];
  const { root, chain, anomalous } = start ? rootCauseFrom(start.id) : { root: null, chain: [], anomalous: [] };
  const evidence: string[] = [];
  const recommendations: IncidentAnalysis['recommendations'] = [];

  if (!root) {
    return {
      summary: 'No affected service could be identified for this incident.',
      rootServiceId: null, rootServiceName: null, confidence: 0.1, chain: [], evidence: [],
      recommendations: [{ text: 'Attach a service to the incident to enable dependency-aware analysis.' }],
      source: 'rule-based', generatedAt: now,
    };
  }

  // Evidence: metrics.
  evidence.push(`${root.name}: CPU ${root.cpu.toFixed(0)}%, memory ${root.mem.toFixed(0)}%, p95 ${root.latency.toFixed(0)} ms (baseline ${root.baseLatency} ms), error rate ${root.errorRate.toFixed(2)}%.`);
  if (root.readyPods < root.desiredReplicas) evidence.push(`${root.readyPods}/${root.desiredReplicas} pods ready.`);
  if (root.restarts > 0) evidence.push(`${root.restarts} container restart(s) since last rollout.`);
  for (const f of root.activeFaults) evidence.push(`Active signal: ${f.label}.`);

  // Evidence: recent release correlation.
  const recentDeploy = s.deployments.find((d) => d.serviceId === root.id && now - d.startedAt < 20 * 60_000);
  if (recentDeploy) {
    const mins = Math.max(1, Math.round((now - recentDeploy.startedAt) / 60_000));
    evidence.push(`Release ${recentDeploy.toVersion} (${recentDeploy.status.replace('_', ' ')}) started ${mins} min ago by ${recentDeploy.actor}.`);
  }

  // Evidence: recent warning/error logs for the root.
  const errs = s.logs.filter((l) => l.serviceId === root.id && (l.level === 'ERROR' || l.level === 'FATAL' || l.level === 'WARN')).slice(-3);
  for (const l of errs) evidence.push(`Log [${l.level}] ${l.message}`);

  // Recommendations derived from active faults and symptoms.
  const seen = new Set<string>();
  for (const f of root.activeFaults) {
    const r = faultToRunbook(f.type);
    if (r && !seen.has(r.text)) {
      seen.add(r.text);
      recommendations.push(r);
    }
  }
  if (recentDeploy && recentDeploy.status === 'succeeded' && !recentDeploy.isRollback && root.errorRate > 2 && !recommendations.some((r) => r.runbookId === 'rb-rollback')) {
    recommendations.unshift({ text: `Error rate rose after release ${recentDeploy.toVersion}. Roll back to ${recentDeploy.fromVersion} if the regression is confirmed.`, runbookId: 'rb-rollback' });
  }
  if (root.cpu > 85 && !recommendations.some((r) => r.runbookId === 'rb-scale-up')) {
    recommendations.push({ text: 'CPU is saturated — scale out to restore headroom.', runbookId: 'rb-scale-up' });
  }
  if (!recommendations.length) {
    recommendations.push({ text: 'No single cause identified. Compare recent changes, dependency health and traffic shape before acting.' });
  }

  // Confidence: stronger when a fault signal, a release and a dependency chain agree.
  let confidence = 0.45;
  if (root.activeFaults.length) confidence += 0.2;
  if (recentDeploy) confidence += 0.1;
  if (chain.length > 1) confidence += 0.1;
  if (anomalous.length === 1) confidence += 0.05;
  confidence = Math.min(0.95, Math.round(confidence * 100) / 100);

  const downstream = chain.length > 1 ? ` The failure propagates through ${chain.map((c) => c.name).join(' → ')}.` : '';
  const summary =
    root.id === start?.id
      ? `Root cause is localised to ${root.name}${root.activeFaults[0] ? `: ${root.activeFaults[0].label.toLowerCase()}` : ' (metric saturation)'}.${downstream}`
      : `Upstream symptoms in ${start?.name} trace to ${root.name}${root.activeFaults[0] ? `: ${root.activeFaults[0].label.toLowerCase()}` : ''}.${downstream}`;

  return {
    summary,
    rootServiceId: root.id,
    rootServiceName: root.name,
    confidence,
    chain: chain.map((c) => c.name),
    evidence,
    recommendations,
    source: 'rule-based',
    generatedAt: now,
  };
}

// ─────────────────────────── capacity forecasting ───────────────────────────

export function forecasts(): Forecast[] {
  const s = getStore();
  const out: Forecast[] = [];
  for (const svc of s.services) {
    const pts = svc.history.slice(-60).map((h) => ({ t: h.t, v: h.mem }));
    const f = linearForecast(pts, 100);
    out.push({
      serviceId: svc.id,
      serviceName: svc.name,
      metric: 'mem',
      current: Math.round(f.current),
      slopePerMin: f.slopePerMin,
      minutesToFull: f.minutesToFull,
      verdict: verdict(f.minutesToFull, f.slopePerMin, 'memory'),
    });
  }
  const hostPts = s.hostHistory.slice(-120).filter((h) => h.disk !== null).map((h) => ({ t: h.t, v: h.disk as number }));
  if (hostPts.length) {
    const f = linearForecast(hostPts, 100);
    out.push({
      serviceId: 'this-host', serviceName: 'This host (real)', metric: 'disk', current: Math.round(f.current * 10) / 10,
      slopePerMin: f.slopePerMin, minutesToFull: f.minutesToFull, verdict: verdict(f.minutesToFull, f.slopePerMin, 'disk'),
    });
  }
  return out.sort((a, b) => (a.minutesToFull ?? Infinity) - (b.minutesToFull ?? Infinity));
}

function verdict(minutes: number | null, slope: number, what: string): string {
  if (minutes === null) return slope > 0 ? `${what} rising slowly — no exhaustion predicted` : `${what} stable`;
  if (minutes < 5) return `${what} exhaustion imminent (< 5 min)`;
  if (minutes < 60) return `${what} full in about ${minutes} min at current trend`;
  return `${what} full in about ${Math.round(minutes / 60)} h at current trend`;
}

// ─────────────────────────── log patterns ───────────────────────────

export interface LogPattern {
  pattern: string;
  count: number;
  level: LogLine['level'];
  services: string[];
  sample: string;
  lastSeen: number;
}

const LEVEL_RANK: Record<LogLine['level'], number> = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3, FATAL: 4 };

export function clusterLogs(lines: LogLine[], limit = 12): LogPattern[] {
  const map = new Map<string, LogPattern>();
  for (const l of lines) {
    const key = normalizeLogLine(l.message);
    const cur = map.get(key);
    if (!cur) {
      map.set(key, { pattern: key, count: 1, level: l.level, services: [l.service], sample: l.message, lastSeen: l.ts });
    } else {
      cur.count++;
      if (LEVEL_RANK[l.level] > LEVEL_RANK[cur.level]) cur.level = l.level;
      if (!cur.services.includes(l.service)) cur.services.push(l.service);
      cur.lastSeen = Math.max(cur.lastSeen, l.ts);
    }
  }
  return [...map.values()]
    .sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || b.count - a.count)
    .slice(0, limit);
}

