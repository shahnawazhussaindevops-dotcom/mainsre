// Builds the single JSON snapshot the console polls every 2 seconds.
import type { Pod, Service, Snapshot } from '@/lib/types';
import { advance } from '@/lib/sim/engine';
import { getStore } from '@/lib/sim/store';
import { collectHost } from '@/lib/host';
import { forecasts } from '@/lib/analysis';
import { allRunbooks, localExecEnabled } from '@/lib/runbooks';
import { aiProvider } from '@/lib/ai';
import { slackConfigured } from '@/lib/notify';
import { startProbeLoop, uptimePct } from '@/lib/probes';

export async function buildSnapshot(): Promise<Snapshot> {
  startProbeLoop();
  advance();
  const s = getStore();
  const now = Date.now();
  const host = await collectHost().catch(() => null);

  const services: Service[] = s.services.map((svc) => ({
    ...svc,
    history: svc.history.slice(-60),
    activeFaults: [...svc.activeFaults],
  }));
  const pods: Pod[] = s.pods.map((p) => ({
    id: p.id, name: p.name, serviceId: p.serviceId, serviceName: p.serviceName, status: p.status,
    ready: p.ready, restarts: p.restarts, node: p.node, version: p.version,
    ageSec: Math.max(0, Math.round((now - p.startedAt) / 1000)),
  }));

  const open = s.incidents.filter((i) => !['resolved', 'mitigated'].includes(i.status));
  const openCritical = open.filter((i) => i.severity === 'critical').length;
  const openWarning = open.filter((i) => i.severity === 'warning').length;
  const healthy = services.filter((x) => x.health === 'healthy').length;
  const degraded = services.filter((x) => x.health === 'degraded').length;
  const down = services.filter((x) => x.health === 'down').length;
  const score = Math.max(0, Math.min(100, Math.round((healthy / services.length) * 100 - openCritical * 5 - openWarning * 2 - down * 5)));

  const recent = s.series.slice(-120);
  const avgErr = recent.length ? recent.reduce((a, p) => a + p.errorRate, 0) / recent.length : 0;
  const recentWindow = s.series.slice(-30);
  const recentErr = recentWindow.length ? recentWindow.reduce((a, p) => a + p.errorRate, 0) / recentWindow.length : 0;
  const allowedErr = Math.max(0.0001, 100 - s.settings.sloTarget);
  const availability = Math.round((100 - avgErr) * 1000) / 1000;
  const budgetConsumed = (avgErr / allowedErr) * 100;

  return {
    ts: now,
    mode: 'demo',
    tickCount: s.tickCount,
    host,
    services,
    pods,
    deployments: s.deployments.slice(0, 25),
    incidents: s.incidents,
    rules: s.rules,
    alertStates: s.alertStates,
    probes: s.probes.map((p) => ({ ...p, results: p.results.slice(-60) })),
    runbooks: allRunbooks(),
    executions: s.executions.slice(0, 15),
    series: s.series,
    logs: s.logs.slice(-40),
    audit: s.audit.slice(0, 60),
    settings: {
      autoIncidents: s.settings.autoIncidents,
      slackEnabled: s.settings.slackEnabled,
      sloTarget: s.settings.sloTarget,
      faultRate: s.settings.faultRate,
      demoFaultsEnabled: s.settings.demoFaultsEnabled,
      slackConfigured: slackConfigured(),
    },
    slo: {
      target: s.settings.sloTarget,
      availability,
      budgetRemainingPct: Math.round(Math.max(0, 100 - budgetConsumed) * 10) / 10,
      burnRate: Math.round((recentErr / allowedErr) * 100) / 100,
      windowSamples: recent.length,
    },
    health: { score, healthy, degraded, down, total: services.length },
    forecasts: forecasts(),
    integrations: {
      ai: aiProvider(),
      prometheus: Boolean(process.env.PROMETHEUS_URL?.trim()),
      slack: slackConfigured(),
      localExec: localExecEnabled(),
      kubernetes: 'simulated',
    },
  };
}

export { uptimePct };
