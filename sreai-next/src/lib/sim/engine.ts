// Deterministic-enough fleet simulation used in DEMO mode.
// The engine advances in fixed 2-second steps whenever state is read or mutated
// ("lazy ticking"), so it needs no timers and stays consistent across requests.
// Real telemetry (host metrics, HTTP probes, Prometheus) is layered on top.
import type {
  AlertState, Deployment, FaultType, Health, LogLevel, MetricKey, Pod, Service, SeriesPoint,
} from '@/lib/types';
import {
  getStore, addLog, createIncident, setIncidentStatus, nextId, audit, type Fault, type Store, type StoredPod,
} from './store';
import { recordProbeResult } from '@/lib/probes';

export const STEP_MS = 2000;
const WARMUP_STEPS = 45;
const MAX_CATCHUP = 60;
const ZONES = ['eu-west-1a', 'eu-west-1b', 'eu-west-1c'];

const FAULTS: Record<FaultType, { label: string; minMs: number; maxMs: number; target: 'any' | 'db' | 'stateless' }> = {
  cpu: { label: 'CPU saturation from a noisy neighbour', minMs: 60_000, maxMs: 100_000, target: 'any' },
  latency: { label: 'Slow downstream calls (connection pool exhausted)', minMs: 60_000, maxMs: 100_000, target: 'stateless' },
  errors: { label: 'Unhandled exception in request handler', minMs: 50_000, maxMs: 90_000, target: 'stateless' },
  memleak: { label: 'Heap growth from an unbounded request cache', minMs: 300_000, maxMs: 300_000, target: 'stateless' },
  crash: { label: 'Crash loop after a bad configuration', minMs: 90_000, maxMs: 150_000, target: 'stateless' },
  'bad-release': { label: 'Regression introduced by the latest release', minMs: 120_000, maxMs: 180_000, target: 'stateless' },
  'db-slow': { label: 'Lock contention on hot tables', minMs: 60_000, maxMs: 120_000, target: 'db' },
};

const ROUTES: Record<string, string[]> = {
  'edge-gateway': ['/', '/static/app.js', '/api/v1/session'],
  'frontend-web': ['/', '/products/:slug', '/cart'],
  'auth-api': ['/v1/token', '/v1/session', '/v1/me'],
  'catalog-api': ['/v1/products', '/v1/products/:id', '/v1/categories'],
  'cart-api': ['/v1/cart', '/v1/cart/items'],
  'checkout-api': ['/v1/orders', '/v1/checkout/confirm'],
  'search-api': ['/v1/search?q=', '/v1/suggest'],
};

const rand = Math.random;
const noise = (a: number) => (rand() * 2 - 1) * a;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const hex = (n: number) => Array.from({ length: n }, () => Math.floor(rand() * 16).toString(16)).join('');

// ─────────────────────────── public: advance the clock ───────────────────────────

export function advance(now = Date.now()): void {
  const s = getStore();
  if (!s.lastTick) {
    seedHistory(s, now);
  }
  let steps = 0;
  while (s.lastTick + STEP_MS <= now && steps < MAX_CATCHUP) {
    s.lastTick += STEP_MS;
    step(s, s.lastTick, false);
    steps++;
  }
  if (s.lastTick + STEP_MS <= now) s.lastTick = now; // server was paused; skip the gap
}

function seedHistory(s: Store, now: number): void {
  s.lastTick = now - WARMUP_STEPS * STEP_MS;
  // A few past releases so the deployment history is not empty.
  const seeds: [string, number][] = [['checkout-api', 5 * 3600e3], ['search-api', 3 * 3600e3], ['catalog-api', 26 * 3600e3]];
  for (const [id, ago] of seeds) {
    const svc = s.services.find((x) => x.id === id);
    if (!svc) continue;
    const from = bump(svc.version, -1);
    s.deployments.unshift({
      id: nextId('dep-'), serviceId: id, serviceName: svc.name, fromVersion: from, toVersion: svc.version,
      status: 'succeeded', startedAt: now - ago, finishedAt: now - ago + 40_000, actor: 'ci-bot',
      reason: 'Scheduled release', isRollback: false,
    });
  }
  for (let i = 0; i < WARMUP_STEPS; i++) {
    s.lastTick += STEP_MS;
    step(s, s.lastTick, true);
  }
  s.lastTick = Math.max(s.lastTick, now - STEP_MS);
}

// ─────────────────────────── one simulation step ───────────────────────────

function step(s: Store, t: number, warm: boolean): void {
  s.tickCount++;
  expireFaults(s, t);
  if (!warm && s.settings.demoFaultsEnabled && rand() < s.settings.faultRate) injectRandomFault(s, t);

  for (const svc of s.services) {
    const crashing = hasFault(s, svc.id, 'crash');
    reconcilePods(s, svc, t, crashing);
  }
  progressDeployments(s, t);

  // Compute metrics data-tier first so dependants can read their dependencies.
  const ordered = [...s.services].sort((a, b) => a.layer - b.layer);
  for (const svc of ordered) updateMetrics(s, svc, t, warm);

  for (const svc of s.services) {
    svc.readyPods = s.pods.filter((p) => p.serviceId === svc.id && p.ready).length;
    svc.health = healthOf(svc);
    svc.activeFaults = s.faults
      .filter((f) => f.serviceId === svc.id)
      .map((f) => ({ id: f.id, type: f.type, label: f.label, until: f.until }));
    svc.history.push({ t, cpu: svc.cpu, mem: svc.mem, latency: svc.latency, rps: svc.rps, errorRate: svc.errorRate });
    if (svc.history.length > 150) svc.history.splice(0, svc.history.length - 150);
  }

  emitLogs(s, t);
  if (!warm) evaluateAlerts(s, t);
  for (const p of s.probes) {
    if (p.source !== 'demo' || !p.serviceId) continue;
    const svc = s.services.find((x) => x.id === p.serviceId);
    if (!svc) continue;
    const ok = svc.health !== 'down' && svc.errorRate < 5;
    if (!warm) {
      recordProbeResult(p, { ts: t, ok, status: ok ? 200 : 503, latencyMs: Math.round(svc.latency), error: ok ? undefined : 'simulated upstream failure' });
    } else {
      p.lastCheckedAt = t;
    }
  }
  recordSeries(s, t);
}

function expireFaults(s: Store, t: number): void {
  s.faults = s.faults.filter((f) => f.until > t);
}

function hasFault(s: Store, serviceId: string, type: FaultType): boolean {
  return s.faults.some((f) => f.serviceId === serviceId && f.type === type);
}

function injectRandomFault(s: Store, t: number): void {
  const candidates = s.services.filter((x) => x.kind !== 'gateway');
  const svc = candidates[Math.floor(rand() * candidates.length)];
  const types = (Object.keys(FAULTS) as FaultType[]).filter((ty) => {
    const def = FAULTS[ty];
    if (def.target === 'db') return svc.kind === 'db';
    if (svc.kind === 'db' || svc.kind === 'queue') return ty === 'cpu';
    if (svc.kind === 'cache' && (ty === 'crash' || ty === 'memleak')) return false;
    return true;
  });
  const type = types[Math.floor(rand() * types.length)];
  if (s.faults.some((f) => f.serviceId === svc.id && f.type === type)) return;
  const def = FAULTS[type];
  s.faults.push({
    id: nextId('flt-'), serviceId: svc.id, type, label: def.label,
    until: t + def.minMs + rand() * (def.maxMs - def.minMs), startedAt: t, source: 'random',
  });
}

/** Operator-triggered fault injection (Settings → Chaos). */
export function injectFault(serviceId: string, type: FaultType, actor: string): Fault {
  const s = getStore();
  const svc = s.services.find((x) => x.id === serviceId);
  if (!svc) throw new Error('Unknown service.');
  const def = FAULTS[type];
  if (!def) throw new Error('Unknown fault type.');
  if (def.target === 'db' && svc.kind !== 'db') throw new Error(`${type} only applies to database services.`);
  const t = Date.now();
  const fault: Fault = {
    id: nextId('flt-'), serviceId, type, label: def.label,
    until: t + def.maxMs, startedAt: t, source: 'chaos',
  };
  s.faults = s.faults.filter((f) => !(f.serviceId === serviceId && f.type === type));
  s.faults.push(fault);
  audit(actor, 'chaos.inject', svc.name, `${type} for ${Math.round(def.maxMs / 1000)}s`);
  return fault;
}

export function clearFaults(serviceId: string, types?: FaultType[]): number {
  const s = getStore();
  const before = s.faults.length;
  s.faults = s.faults.filter((f) => !(f.serviceId === serviceId && (!types || types.includes(f.type))));
  return before - s.faults.length;
}

// ─────────────────────────── metrics model ───────────────────────────

function updateMetrics(s: Store, svc: Service, t: number, warm: boolean): void {
  const hour = ((t / 3600e3) % 24) / 24;
  const diurnal = 1 + 0.22 * Math.sin(2 * Math.PI * (hour - 0.33));
  const f = { cpuBoost: 0, latMult: 1, errAdd: 0, leak: false, crash: false };
  for (const fault of s.faults) {
    if (fault.serviceId !== svc.id) continue;
    switch (fault.type) {
      case 'cpu': f.cpuBoost += 42; break;
      case 'latency': f.latMult *= 3.2; break;
      case 'errors': f.errAdd += 3.5; break;
      case 'memleak': f.leak = true; break;
      case 'crash': f.crash = true; f.errAdd += 6; break;
      case 'bad-release': f.latMult *= 2.1; f.errAdd += 1.8; f.cpuBoost += 12; break;
      case 'db-slow': f.latMult *= 14; f.errAdd += 0.6; break;
    }
  }

  const deps = svc.deps.map((id) => s.services.find((x) => x.id === id)).filter(Boolean) as Service[];
  const depLatency = deps.length ? Math.max(...deps.map((d) => d.latency)) : 0;
  const depErrors = deps.reduce((acc, d) => acc + Math.max(0, d.errorRate - 0.5) * 0.45, 0);

  // Traffic: diurnal curve plus noise, smoothed.
  const rpsTarget = svc.baseRps * diurnal * (1 + noise(0.05));
  svc.rps = round(svc.rps + (rpsTarget - svc.rps) * 0.4, 0);

  // CPU follows traffic; faults add pressure.
  const cpuTarget = svc.baseCpu * (svc.rps / svc.baseRps) + f.cpuBoost + noise(2);
  svc.cpu = round(clamp(svc.cpu + (cpuTarget - svc.cpu) * 0.35, 1, 100));

  // Memory: leaks grow linearly until the container is OOM-killed.
  if (f.leak) {
    svc.mem = svc.mem + 0.9 + noise(0.15);
  } else {
    svc.mem = svc.mem + (svc.baseMem - svc.mem) * 0.08 + noise(0.3);
  }
  svc.mem = round(clamp(svc.mem, 5, 99.5));
  if (f.leak && svc.mem >= 97) {
    svc.restarts += 1;
    svc.mem = round(svc.baseMem * 0.55);
    s.faults = s.faults.filter((x) => !(x.serviceId === svc.id && x.type === 'memleak'));
    if (!warm) addLog(svc.id, 'FATAL', 'OOMKilled: container exceeded its memory limit and was restarted', t);
  }

  // Latency: queueing grows with CPU; dependencies add their latency.
  const latTarget = svc.baseLatency * (1 + (svc.cpu / 100) ** 2 * 2.2) * f.latMult + depLatency * 0.3 + noise(svc.baseLatency * 0.05);
  svc.latency = round(clamp(svc.latency + (latTarget - svc.latency) * 0.5, 1, 20000), 0);

  // Errors: own faults plus propagated errors from failing dependencies.
  const errTarget = 0.12 + Math.abs(noise(0.05)) + f.errAdd + depErrors + (svc.cpu > 95 ? 1.5 : 0) + (f.crash ? 3 : 0);
  svc.errorRate = round(clamp(svc.errorRate + (errTarget - svc.errorRate) * 0.5, 0, 100), 2);
}

function healthOf(svc: Service): Health {
  if (svc.readyPods === 0 || svc.errorRate >= 25) return 'down';
  if (svc.readyPods < svc.desiredReplicas || svc.errorRate > 2 || svc.cpu > 85 || svc.latency > svc.baseLatency * 3 || svc.mem > 92) {
    return 'degraded';
  }
  return 'healthy';
}

// ─────────────────────────── pods ───────────────────────────

function reconcilePods(s: Store, svc: Service, t: number, crashing: boolean): void {
  let pods = s.pods.filter((p) => p.serviceId === svc.id);
  while (pods.length < svc.desiredReplicas) {
    const pod: StoredPod = {
      id: nextId('pod-'),
      name: `${svc.id}-${hex(5)}-${hex(5)}`,
      serviceId: svc.id,
      serviceName: svc.name,
      status: 'Pending',
      ready: false,
      restarts: 0,
      node: `node-${svc.zone.slice(-2)}-${String(pods.length + 1).padStart(2, '0')}`,
      ageSec: 0,
      version: svc.version,
      startedAt: t,
      readyAt: t + 6000,
      restartingUntil: 0,
    };
    s.pods.push(pod);
    pods.push(pod);
  }
  while (pods.length > svc.desiredReplicas) {
    const victim = pods.pop()!;
    s.pods = s.pods.filter((p) => p.id !== victim.id);
  }
  pods.forEach((p, i) => {
    p.version = svc.version;
    p.ageSec = Math.round((t - p.startedAt) / 1000);
    if (t < p.readyAt) {
      p.status = 'Pending';
      p.ready = false;
    } else if (t < p.restartingUntil) {
      p.status = 'Pending';
      p.ready = false;
    } else if (crashing && i === 0) {
      p.status = 'CrashLoopBackOff';
      p.ready = false;
      if (rand() < 1 / 15) {
        p.restarts += 1;
        svc.restarts += 1;
        addLog(svc.id, 'FATAL', 'panic: failed to load config: missing required key DATABASE_URL (back-off restarting)', t);
      }
    } else {
      p.status = 'Running';
      p.ready = true;
    }
  });
}

/** Rolling restart of every pod of a service (clears leaks and crash loops). */
export function restartService(serviceId: string, actor: string): number {
  const s = getStore();
  const svc = s.services.find((x) => x.id === serviceId);
  if (!svc) throw new Error('Unknown service.');
  const t = Date.now();
  const pods = s.pods.filter((p) => p.serviceId === serviceId);
  pods.forEach((p, i) => {
    p.restartingUntil = t + 3000 + i * 1500;
  });
  clearFaults(serviceId, ['memleak', 'crash']);
  svc.restarts = 0;
  audit(actor, 'service.restart', svc.name, `${pods.length} pods rolled`);
  return pods.length;
}

export function restartPod(podId: string, actor: string): Pod {
  const s = getStore();
  const pod = s.pods.find((p) => p.id === podId);
  if (!pod) throw new Error('Unknown pod.');
  const t = Date.now();
  pod.restartingUntil = t + 4000;
  const svc = s.services.find((x) => x.id === pod.serviceId);
  if (svc && hasFault(s, svc.id, 'crash')) {
    clearFaults(svc.id, ['crash']);
    svc.restarts = 0;
  }
  audit(actor, 'pod.restart', pod.name, svc?.name ?? '');
  return pod;
}

export function scaleService(serviceId: string, replicas: number, actor: string): number {
  const s = getStore();
  const svc = s.services.find((x) => x.id === serviceId);
  if (!svc) throw new Error('Unknown service.');
  const n = clamp(Math.round(replicas), 1, 8);
  const from = svc.desiredReplicas;
  svc.desiredReplicas = n;
  audit(actor, 'service.scale', svc.name, `${from} → ${n} replicas`);
  return n;
}

// ─────────────────────────── deployments ───────────────────────────

export function bump(version: string, delta: number): string {
  const m = version.match(/^(v?)(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return version;
  const patch = Math.max(0, Number(m[4]) + delta);
  return `${m[1]}${m[2]}.${m[3]}.${patch}`;
}

export function startDeployment(serviceId: string, toVersion: string | undefined, actor: string, reason: string, isRollback = false): Deployment {
  const s = getStore();
  const svc = s.services.find((x) => x.id === serviceId);
  if (!svc) throw new Error('Unknown service.');
  if (s.deployments.some((d) => d.serviceId === serviceId && d.status === 'in_progress')) {
    throw new Error(`A deployment is already in progress for ${svc.name}.`);
  }
  const target = toVersion?.trim() || bump(svc.version, 1);
  if (target === svc.version) throw new Error('Target version is already running.');
  const t = Date.now();
  const dep: Deployment = {
    id: nextId('dep-'), serviceId, serviceName: svc.name, fromVersion: svc.version, toVersion: target,
    status: 'in_progress', startedAt: t, finishedAt: null, actor, reason: reason || (isRollback ? 'Rollback' : 'Manual release'), isRollback,
  };
  s.deployments.unshift(dep);
  if (s.deployments.length > 80) s.deployments.length = 80;
  svc.previousVersion = svc.version;
  s.pods.filter((p) => p.serviceId === serviceId).forEach((p, i) => {
    p.restartingUntil = t + 2000 + i * 2500;
  });
  audit(actor, isRollback ? 'deploy.rollback' : 'deploy.start', svc.name, `${dep.fromVersion} → ${dep.toVersion}`);
  return dep;
}

export function rollbackDeployment(deploymentId: string, actor: string): Deployment {
  const s = getStore();
  const dep = s.deployments.find((d) => d.id === deploymentId);
  if (!dep) throw new Error('Unknown deployment.');
  if (dep.status !== 'succeeded') throw new Error('Only succeeded deployments can be rolled back.');
  return startDeployment(dep.serviceId, dep.fromVersion, actor, `Rollback of ${dep.toVersion}`, true);
}

function progressDeployments(s: Store, t: number): void {
  for (const dep of s.deployments) {
    if (dep.status !== 'in_progress' || t - dep.startedAt < 7000) continue;
    const svc = s.services.find((x) => x.id === dep.serviceId);
    dep.status = 'succeeded';
    dep.finishedAt = t;
    if (!svc) continue;
    svc.version = dep.toVersion;
    if (dep.isRollback) {
      // The rollback is the fix: clear regression faults and mark the bad release.
      clearFaults(svc.id, ['bad-release']);
      const bad = s.deployments.find((d) => d.serviceId === svc.id && d.status === 'succeeded' && !d.isRollback && d.toVersion === dep.fromVersion);
      if (bad) bad.status = 'rolled_back';
    } else if (rand() < 0.3) {
      // A share of releases ship a regression: the error/latency spike follows the deploy.
      const def = FAULTS['bad-release'];
      s.faults.push({
        id: nextId('flt-'), serviceId: svc.id, type: 'bad-release', label: `${def.label} (${dep.toVersion})`,
        until: t + def.minMs + rand() * (def.maxMs - def.minMs), startedAt: t, source: 'deploy',
      });
    }
  }
}

// ─────────────────────────── logs ───────────────────────────

function emitLogs(s: Store, t: number): void {
  for (const svc of s.services) {
    if (rand() < 0.45) {
      const routes = ROUTES[svc.id] ?? ['/healthz', '/metrics'];
      const route = routes[Math.floor(rand() * routes.length)];
      const code = rand() < svc.errorRate / 100 ? 500 : rand() < 0.02 ? 404 : 200;
      const level = code >= 500 ? 'ERROR' : 'INFO';
      addLog(svc.id, level, `${rand() < 0.8 ? 'GET' : 'POST'} ${route} ${code} ${Math.round(svc.latency * (0.6 + rand() * 0.8))}ms trace=${hex(12)}`, t);
    }
    if (svc.errorRate > 1 && rand() < 0.5) {
      const deps = svc.deps.map((id) => s.services.find((x) => x.id === id)).filter((d): d is Service => Boolean(d && d.errorRate > 5));
      if (deps.length) {
        addLog(svc.id, 'ERROR', `dial tcp ${deps[0].id}: connection refused (upstream unavailable)`, t);
      } else {
        addLog(svc.id, 'WARN', 'context deadline exceeded while waiting for upstream response', t);
      }
    }
    if (rand() < 0.35) {
      for (const f of s.faults) {
        if (f.serviceId !== svc.id) continue;
        const msg = FAULT_LOGS[f.type][Math.floor(rand() * FAULT_LOGS[f.type].length)];
        addLog(svc.id, msg[0], msg[1], t);
      }
    }
  }
  if (rand() < 0.04) {
    const db = s.services.find((x) => x.kind === 'db');
    if (db) addLog(db.id, 'INFO', 'checkpoint complete: wrote 1832 buffers (2.1%); distance=512MB', t);
  }
}

const FAULT_LOGS: Record<FaultType, [LogLevel, string][]> = {
  cpu: [['WARN', 'cgroup throttled: cpu.stat nr_throttled increased'], ['WARN', 'event loop lag 340ms']],
  latency: [['WARN', 'upstream timed out after 2000ms (pool wait 1.8s)'], ['WARN', 'connection pool exhausted: 0/40 idle']],
  errors: [['ERROR', 'panic recovered: nil pointer dereference in OrderHandler.Handle'], ['ERROR', 'HTTP 500 Internal Server Error']],
  memleak: [['WARN', 'GC pause 412ms, heap 1.8GiB of 2.0GiB'], ['WARN', 'request cache grew to 94k entries without eviction']],
  crash: [['ERROR', 'readiness probe failed: connection refused :8080']],
  'bad-release': [['WARN', 'deprecated code path hit: legacy pricing v1'], ['ERROR', 'schema mismatch decoding payload (v2 contract)']],
  'db-slow': [['WARN', 'could not obtain lock on relation "orders" (waited 1800ms)'], ['WARN', 'statement_timeout: query cancelled after 5000ms']],
};

// ─────────────────────────── alerting ───────────────────────────

export function metricValue(svc: Service, metric: MetricKey): number {
  switch (metric) {
    case 'cpu': return svc.cpu;
    case 'mem': return svc.mem;
    case 'latency': return svc.latency;
    case 'errorRate': return svc.errorRate;
    case 'restarts': return svc.restarts;
    case 'rps': return svc.rps;
  }
}

function evaluateAlerts(s: Store, t: number): void {
  const states: AlertState[] = [];
  for (const rule of s.rules) {
    for (const svc of s.services) {
      const key = `${rule.id}:${svc.id}`;
      const value = metricValue(svc, rule.metric);
      const breach = rule.enabled && (rule.op === '>' ? value > rule.threshold : value < rule.threshold);
      const pending = breach ? (s.ruleCounters[key] ?? 0) + 1 : 0;
      s.ruleCounters[key] = pending;
      const wasFiring = Boolean(s.firing[key]);

      if (breach && !wasFiring && pending >= rule.forSamples) {
        s.firing[key] = true;
        const open = s.incidents.find(
          (i) => i.ruleId === rule.id && i.serviceId === svc.id && !['resolved', 'mitigated'].includes(i.status),
        );
        if (!open && s.settings.autoIncidents) {
          createIncident({
            title: `${rule.name} on ${svc.name}`,
            severity: rule.severity,
            serviceId: svc.id,
            source: 'alert',
            ruleId: rule.id,
            description: `${rule.metric} = ${round(value)} ${rule.op} ${rule.threshold} for ${rule.forSamples} consecutive samples. Service version ${svc.version}, ${svc.readyPods}/${svc.desiredReplicas} pods ready.`,
            tags: [rule.metric, 'auto', svc.kind],
          });
        }
      } else if (!breach && wasFiring) {
        s.firing[key] = false;
        for (const inc of s.incidents) {
          if (inc.ruleId === rule.id && inc.serviceId === svc.id && ['open', 'acknowledged', 'investigating'].includes(inc.status)) {
            setIncidentStatus(inc, 'mitigated', `${rule.metric} back within threshold — auto-mitigated`, 'system');
          }
        }
      }
      if (rule.enabled) {
        states.push({
          ruleId: rule.id, ruleName: rule.name, serviceId: svc.id, serviceName: svc.name,
          value: round(value), firing: Boolean(s.firing[key]), pending, severity: rule.severity,
        });
      }
    }
  }
  s.alertStates = states;
  void t;
}

// ─────────────────────────── fleet series ───────────────────────────

function recordSeries(s: Store, t: number): void {
  const gw = s.services.find((x) => x.kind === 'gateway') ?? s.services[0];
  const point: SeriesPoint = {
    t,
    rps: gw.rps,
    latency: gw.latency,
    errorRate: gw.errorRate,
    cpu: round(s.services.reduce((a, x) => a + x.cpu, 0) / s.services.length),
    healthy: s.services.filter((x) => x.health === 'healthy').length,
    total: s.services.length,
  };
  s.series.push(point);
  if (s.series.length > 240) s.series.splice(0, s.series.length - 240);
}

export function serviceDeps(serviceId: string): string[] {
  return getStore().services.find((x) => x.id === serviceId)?.deps ?? [];
}

export { FAULTS, ZONES };
