// Static catalog for DEMO mode: the simulated service topology, default alert
// rules and built-in runbooks. Every runbook step that is marked with a
// `localCommand` is read-only and is the ONLY thing that can ever run for real.
import type { AlertRule, Runbook, ServiceDef } from '@/lib/types';

export const SERVICE_DEFS: ServiceDef[] = [
  { id: 'edge-gateway', name: 'edge-gateway', kind: 'gateway', zone: 'eu-west-1a', layer: 3, deps: ['frontend-web', 'auth-api', 'catalog-api', 'checkout-api'], version: 'v3.8.0', replicas: 3, baseCpu: 28, baseMem: 42, baseRps: 920, baseLatency: 42, description: 'Public ingress, TLS termination and routing.' },
  { id: 'frontend-web', name: 'frontend-web', kind: 'web', zone: 'eu-west-1b', layer: 3, deps: ['catalog-api'], version: 'v5.1.2', replicas: 3, baseCpu: 22, baseMem: 38, baseRps: 640, baseLatency: 64, description: 'Server-rendered storefront.' },
  { id: 'auth-api', name: 'auth-api', kind: 'api', zone: 'eu-west-1a', layer: 2, deps: ['postgres-primary', 'redis-cache'], version: 'v2.7.4', replicas: 2, baseCpu: 31, baseMem: 47, baseRps: 410, baseLatency: 55, description: 'Login, sessions and tokens.' },
  { id: 'catalog-api', name: 'catalog-api', kind: 'api', zone: 'eu-west-1b', layer: 2, deps: ['postgres-primary', 'search-api'], version: 'v4.2.0', replicas: 3, baseCpu: 36, baseMem: 51, baseRps: 780, baseLatency: 88, description: 'Product catalogue reads.' },
  { id: 'cart-api', name: 'cart-api', kind: 'api', zone: 'eu-west-1c', layer: 2, deps: ['redis-cache', 'postgres-primary'], version: 'v1.9.3', replicas: 2, baseCpu: 25, baseMem: 44, baseRps: 365, baseLatency: 47, description: 'Shopping carts.' },
  { id: 'checkout-api', name: 'checkout-api', kind: 'api', zone: 'eu-west-1a', layer: 2, deps: ['cart-api', 'payments-worker', 'auth-api'], version: 'v6.0.1', replicas: 3, baseCpu: 34, baseMem: 56, baseRps: 220, baseLatency: 120, description: 'Order placement orchestration.' },
  { id: 'search-api', name: 'search-api', kind: 'api', zone: 'eu-west-1c', layer: 1, deps: ['redis-cache'], version: 'v3.3.7', replicas: 2, baseCpu: 40, baseMem: 60, baseRps: 500, baseLatency: 70, description: 'Full-text product search.' },
  { id: 'payments-worker', name: 'payments-worker', kind: 'worker', zone: 'eu-west-1b', layer: 1, deps: ['postgres-primary', 'kafka-broker'], version: 'v2.2.0', replicas: 2, baseCpu: 30, baseMem: 49, baseRps: 190, baseLatency: 140, description: 'Card capture and settlement jobs.' },
  { id: 'notifications-worker', name: 'notifications-worker', kind: 'worker', zone: 'eu-west-1c', layer: 1, deps: ['kafka-broker'], version: 'v1.4.9', replicas: 2, baseCpu: 18, baseMem: 36, baseRps: 140, baseLatency: 60, description: 'Email and push notifications.' },
  { id: 'redis-cache', name: 'redis-cache', kind: 'cache', zone: 'eu-west-1a', layer: 0, deps: [], version: 'redis 7.2', replicas: 2, baseCpu: 14, baseMem: 58, baseRps: 2400, baseLatency: 3, description: 'Session, cart and search cache.' },
  { id: 'postgres-primary', name: 'postgres-primary', kind: 'db', zone: 'eu-west-1a', layer: 0, deps: [], version: 'postgres 16.4', replicas: 1, baseCpu: 46, baseMem: 66, baseRps: 1600, baseLatency: 9, description: 'Primary relational store.' },
  { id: 'kafka-broker', name: 'kafka-broker', kind: 'queue', zone: 'eu-west-1b', layer: 0, deps: [], version: 'kafka 3.7', replicas: 3, baseCpu: 33, baseMem: 62, baseRps: 900, baseLatency: 6, description: 'Event bus for orders and payments.' },
];

export const DEFAULT_RULES: AlertRule[] = [
  { id: 'rule-cpu', name: 'High CPU', metric: 'cpu', op: '>', threshold: 85, forSamples: 3, severity: 'critical', enabled: true, createdAt: 0 },
  { id: 'rule-mem', name: 'Memory pressure', metric: 'mem', op: '>', threshold: 90, forSamples: 2, severity: 'warning', enabled: true, createdAt: 0 },
  { id: 'rule-latency', name: 'Slow p95 latency', metric: 'latency', op: '>', threshold: 400, forSamples: 3, severity: 'warning', enabled: true, createdAt: 0 },
  { id: 'rule-errors', name: 'Error rate above 2%', metric: 'errorRate', op: '>', threshold: 2, forSamples: 2, severity: 'critical', enabled: true, createdAt: 0 },
  { id: 'rule-restarts', name: 'Crash looping', metric: 'restarts', op: '>', threshold: 2, forSamples: 1, severity: 'critical', enabled: true, createdAt: 0 },
];

export const BUILTIN_RUNBOOKS: Runbook[] = [
  {
    id: 'rb-restart',
    name: 'Restart service pods',
    description: 'Rolling restart of the target service. Clears crash loops and memory leaks.',
    severity: 'warning',
    builtin: true,
    effect: 'restart',
    steps: [
      { title: 'Confirm target pods', command: 'kubectl get pods -l app={service} -o wide', risk: 'safe', localCommand: 'hostname' },
      { title: 'Rolling restart', command: 'kubectl rollout restart deployment/{service}', risk: 'caution' },
      { title: 'Wait for rollout', command: 'kubectl rollout status deployment/{service} --timeout=120s', risk: 'safe' },
    ],
  },
  {
    id: 'rb-rollback',
    name: 'Roll back last release',
    description: 'Revert the target service to the previous version. Use when an error spike follows a deploy.',
    severity: 'critical',
    builtin: true,
    effect: 'rollback',
    steps: [
      { title: 'Show release history', command: 'kubectl rollout history deployment/{service}', risk: 'safe' },
      { title: 'Undo last rollout', command: 'kubectl rollout undo deployment/{service}', risk: 'caution' },
      { title: 'Verify new ReplicaSet', command: 'kubectl rollout status deployment/{service}', risk: 'safe' },
    ],
  },
  {
    id: 'rb-scale-up',
    name: 'Scale out +1 replica',
    description: 'Add one replica to absorb a traffic or CPU spike.',
    severity: 'warning',
    builtin: true,
    effect: 'scale-up',
    steps: [
      { title: 'Current replicas', command: 'kubectl get deploy {service} -o jsonpath="{.spec.replicas}"', risk: 'safe' },
      { title: 'Scale up by one', command: 'kubectl scale deployment/{service} --replicas=+1', risk: 'caution' },
    ],
  },
  {
    id: 'rb-host-health',
    name: 'Host health check (real)',
    description: 'Read-only check of THIS host: identity, uptime and load. Runs for real when SREAI_ALLOW_LOCAL_EXEC=1.',
    severity: 'info',
    builtin: true,
    effect: 'none',
    steps: [
      { title: 'Host identity', command: 'hostname', risk: 'safe', localCommand: 'hostname' },
      { title: 'Uptime and load', command: 'uptime', risk: 'safe', localCommand: 'uptime' },
      { title: 'Date (clock sanity)', command: 'date', risk: 'safe', localCommand: 'date' },
    ],
  },
  {
    id: 'rb-db-connections',
    name: 'Database connection triage',
    description: 'Check connection saturation and long-running queries on the primary database.',
    severity: 'critical',
    builtin: true,
    effect: 'clear-faults',
    steps: [
      { title: 'Active connections', command: 'psql -c "select count(*) from pg_stat_activity"', risk: 'safe' },
      { title: 'Long-running queries', command: 'psql -c "select pid, now()-query_start, left(query,80) from pg_stat_activity where state=\'active\' order by 2 desc limit 10"', risk: 'safe' },
      { title: 'Terminate idle-in-transaction sessions', command: 'psql -c "select pg_terminate_backend(pid) from pg_stat_activity where state=\'idle in transaction\' and now()-state_change > interval \'5 min\'"', risk: 'destructive' },
    ],
  },
  {
    id: 'rb-cache-flush-check',
    name: 'Cache health check',
    description: 'Inspect Redis memory, evictions and hit ratio before deciding on a flush.',
    severity: 'warning',
    builtin: true,
    effect: 'none',
    steps: [
      { title: 'Memory and evictions', command: 'redis-cli info memory | grep -E "used_memory_human|maxmemory_human"', risk: 'safe' },
      { title: 'Hit ratio', command: 'redis-cli info stats | grep -E "keyspace_hits|keyspace_misses"', risk: 'safe' },
    ],
  },
];

export const CUSTOM_RUNBOOK_EFFECTS = ['restart', 'rollback', 'scale-up', 'clear-faults', 'none'] as const;
