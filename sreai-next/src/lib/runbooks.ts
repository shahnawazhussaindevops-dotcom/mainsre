// Runbook execution. In DEMO mode steps are simulated and the runbook's effect
// (restart, rollback, scale, clear faults) is applied to the simulated fleet.
// Steps with a `localCommand` read REAL facts from this host when
// SREAI_ALLOW_LOCAL_EXEC=1. No arbitrary shell command is ever executed.
import type { Runbook, RunbookExecution, RunbookStep } from '@/lib/types';
import { BUILTIN_RUNBOOKS } from '@/lib/sim/catalog';
import { getStore, audit, nextId } from '@/lib/sim/store';
import { restartService, scaleService, clearFaults, startDeployment, rollbackDeployment } from '@/lib/sim/engine';
import { readLocalFact } from '@/lib/host';

export function localExecEnabled(): boolean {
  return process.env.SREAI_ALLOW_LOCAL_EXEC === '1';
}

export function allRunbooks(): Runbook[] {
  return [...BUILTIN_RUNBOOKS, ...getStore().customRunbooks];
}

export function findRunbook(id: string): Runbook | undefined {
  return allRunbooks().find((r) => r.id === id);
}

export function riskOf(command: string): RunbookStep['risk'] {
  if (/\b(rm|delete|drop|kill|terminate|shutdown|reboot|prune|truncate)\b/i.test(command)) return 'destructive';
  if (/\b(rollout restart|rollout undo|scale|apply|patch|set|restart|flush)\b/i.test(command)) return 'caution';
  return 'safe';
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Applies a runbook's effect to the simulated fleet. Returns a human-readable summary. */
function applyEffect(rb: Runbook, serviceId: string | null, actor: string): string {
  const s = getStore();
  const svc = s.services.find((x) => x.id === serviceId);
  if (rb.effect === 'none') return 'Read-only runbook: no changes made.';
  if (!svc) return 'No target service selected, so no change was applied.';
  try {
    switch (rb.effect) {
      case 'restart': {
        const n = restartService(svc.id, actor);
        return `Rolled ${n} pod(s) of ${svc.name}. Memory leaks and crash loops were cleared.`;
      }
      case 'rollback': {
        const last = s.deployments.find((d) => d.serviceId === svc.id && d.status === 'succeeded' && !d.isRollback);
        if (last) {
          rollbackDeployment(last.id, actor);
          return `Rolling back ${svc.name} from ${last.toVersion} to ${last.fromVersion}.`;
        }
        const dep = startDeployment(svc.id, svc.previousVersion, actor, 'Runbook rollback', true);
        return `Rolling back ${svc.name} to ${dep.toVersion}.`;
      }
      case 'scale-up': {
        const n = scaleService(svc.id, svc.desiredReplicas + 1, actor);
        return `Scaled ${svc.name} to ${n} replicas.`;
      }
      case 'clear-faults': {
        const n = clearFaults(svc.id, ['db-slow', 'latency']);
        return `Cleared ${n} contention signal(s) on ${svc.name}.`;
      }
    }
  } catch (e) {
    return `Effect failed: ${(e as Error).message}`;
  }
  return 'No effect.';
}

export function startExecution(runbookId: string, serviceId: string | null, actor: string): RunbookExecution {
  const s = getStore();
  const rb = findRunbook(runbookId);
  if (!rb) throw new Error('Runbook not found.');
  const svc = serviceId ? s.services.find((x) => x.id === serviceId) : undefined;
  if (serviceId && !svc) throw new Error('Target service not found.');
  if (rb.effect !== 'none' && !svc) throw new Error('This runbook needs a target service.');
  if (s.executions.some((e) => e.status === 'running' && e.serviceId === (svc?.id ?? null) && e.runbookId === rb.id)) {
    throw new Error('This runbook is already running against that target.');
  }

  const exec: RunbookExecution = {
    id: nextId('exe-'),
    runbookId: rb.id,
    runbookName: rb.name,
    serviceId: svc?.id ?? null,
    serviceName: svc?.name ?? 'host',
    status: 'running',
    startedAt: Date.now(),
    finishedAt: null,
    steps: rb.steps.map((st) => ({
      title: st.title,
      command: svc ? st.command.replaceAll('{service}', svc.id) : st.command,
      status: 'pending',
      output: '',
      mode: 'simulated',
      durationMs: null,
    })),
    summary: '',
  };
  s.executions.unshift(exec);
  if (s.executions.length > 60) s.executions.length = 60;
  audit(actor, 'runbook.run', rb.name, svc?.name ?? 'host');

  // Fire-and-forget: the API returns immediately and the UI follows progress via /api/state.
  void runSteps(exec, rb, svc?.id ?? null, actor);
  return exec;
}

async function runSteps(exec: RunbookExecution, rb: Runbook, serviceId: string | null, actor: string): Promise<void> {
  let allOk = true;
  for (let i = 0; i < rb.steps.length; i++) {
    const step = rb.steps[i];
    const ex = exec.steps[i];
    ex.status = 'running';
    const t0 = Date.now();
    await sleep(700 + Math.random() * 700);
    if (step.localCommand && localExecEnabled()) {
      const fact = readLocalFact(step.localCommand);
      ex.mode = 'local';
      ex.output = fact ?? `Unsupported local command: ${step.localCommand}`;
      ex.status = fact === null ? 'failed' : 'done';
    } else {
      ex.mode = 'simulated';
      ex.output = `[demo] simulated run — no command was executed on any server.\n$ ${ex.command}\nexit 0`;
      ex.status = 'done';
    }
    ex.durationMs = Date.now() - t0;
    if (ex.status === 'failed') allOk = false;
  }
  const effect = applyEffect(rb, serviceId, actor);
  exec.status = allOk ? 'succeeded' : 'failed';
  exec.finishedAt = Date.now();
  exec.summary = `${allOk ? 'Completed' : 'Completed with errors'}. ${effect}`;
  audit(actor, 'runbook.finish', rb.name, exec.summary);
}

export function addCustomRunbook(input: {
  name: string;
  description?: string;
  severity?: Runbook['severity'];
  steps: { title?: string; command: string }[];
}, actor = 'user'): Runbook {
  const s = getStore();
  const name = (input.name || '').trim();
  if (!name) throw new Error('Name is required.');
  const steps = (input.steps || []).filter((x) => x.command?.trim());
  if (!steps.length) throw new Error('Add at least one step with a command.');
  const rb: Runbook = {
    id: nextId('rb-custom-'),
    name,
    description: (input.description || '').trim() || 'Custom runbook',
    severity: input.severity ?? 'info',
    builtin: false,
    effect: 'none',
    steps: steps.map((x, i) => ({
      title: (x.title || `Step ${i + 1}`).trim(),
      command: x.command.trim(),
      risk: riskOf(x.command),
    })),
  };
  s.customRunbooks.push(rb);
  audit(actor, 'runbook.create', rb.name, `${rb.steps.length} steps`);
  return rb;
}
