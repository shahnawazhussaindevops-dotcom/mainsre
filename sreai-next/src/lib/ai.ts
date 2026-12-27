// AI assistant. Uses Anthropic or OpenAI when a key is configured; otherwise a
// rule-based responder that answers from LIVE simulation + real host data, so
// every answer is grounded in the current state and never invented.
import { getStore } from '@/lib/sim/store';
import { rootCauseFrom, isAnomalous, forecasts } from '@/lib/analysis';
import { collectHost } from '@/lib/host';
import type { Service } from '@/lib/types';

export type AiProvider = 'anthropic' | 'openai' | 'rule-based';

export function aiProvider(): AiProvider {
  if (process.env.ANTHROPIC_API_KEY?.trim()) return 'anthropic';
  if (process.env.OPENAI_API_KEY?.trim()) return 'openai';
  return 'rule-based';
}

const SYSTEM_PROMPT =
  'You are SREAI, a senior Site Reliability Engineer assistant. Answer operational questions using ONLY the ' +
  'JSON state provided. If the state does not contain the answer, say so. Be concise, use short bullets, and ' +
  'name exact services and numbers. Suggest safe next steps; never claim you executed an action.';

/** Calls the configured LLM. Returns null when no key is configured. Throws on provider errors. */
export async function llmComplete(system: string, user: string): Promise<{ text: string; source: string } | null> {
  const provider = aiProvider();
  if (provider === 'anthropic') {
    const model = process.env.ANTHROPIC_MODEL?.trim() || 'claude-3-5-sonnet-latest';
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY!.trim(),
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({ model, max_tokens: 700, system, messages: [{ role: 'user', content: user }] }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = (data.content || []).map((c) => c.text || '').join('').trim();
    return { text, source: `anthropic:${model}` };
  }
  if (provider === 'openai') {
    const model = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY!.trim()}` },
      body: JSON.stringify({
        model,
        max_tokens: 700,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) throw new Error(`OpenAI API ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return { text: (data.choices?.[0]?.message?.content || '').trim(), source: `openai:${model}` };
  }
  return null;
}

// ─────────────────────────── grounded state summary ───────────────────────────

async function stateSummary() {
  const s = getStore();
  const host = await collectHost();
  const open = s.incidents.filter((i) => !['resolved', 'mitigated'].includes(i.status));
  return {
    fleet: {
      services: s.services.length,
      healthy: s.services.filter((x) => x.health === 'healthy').length,
      degraded: s.services.filter((x) => x.health === 'degraded').map((x) => x.name),
      down: s.services.filter((x) => x.health === 'down').map((x) => x.name),
    },
    openIncidents: open.map((i) => ({ id: i.id, title: i.title, severity: i.severity, status: i.status, service: i.serviceName })),
    services: s.services.map((x) => ({
      name: x.name, health: x.health, version: x.version, cpu: x.cpu, mem: x.mem, p95Ms: x.latency,
      errorPct: x.errorRate, rps: x.rps, pods: `${x.readyPods}/${x.desiredReplicas}`, restarts: x.restarts,
      faults: x.activeFaults.map((f) => f.label),
    })),
    recentDeployments: s.deployments.slice(0, 5).map((d) => ({ service: d.serviceName, from: d.fromVersion, to: d.toVersion, status: d.status, minutesAgo: Math.round((Date.now() - d.startedAt) / 60000) })),
    probes: s.probes.map((p) => ({ name: p.name, source: p.source, failures: p.consecutiveFailures, lastStatus: p.results.at(-1)?.status ?? null })),
    forecasts: forecasts().slice(0, 3),
    thisHost: { name: host.hostname, cpuPct: host.cpuPct, memPct: host.memPct, diskPct: host.diskPct, load: host.load },
  };
}

// ─────────────────────────── rule-based responder ───────────────────────────

const fmt = (n: number, d = 0) => (Number.isFinite(n) ? n.toFixed(d) : '—');

function top(services: Service[], key: (s: Service) => number, n = 3): Service[] {
  return [...services].sort((a, b) => key(b) - key(a)).slice(0, n);
}

export async function ruleBasedAnswer(question: string): Promise<string> {
  const s = getStore();
  const q = question.toLowerCase();
  const open = s.incidents.filter((i) => !['resolved', 'mitigated'].includes(i.status));
  const degraded = s.services.filter((x) => x.health !== 'healthy');
  const host = await collectHost();

  if (/^\s*(help|what can you|commands)/.test(q)) {
    return [
      'I can answer from the live state. Try:',
      '• "How is the fleet doing?" — overall health and SLO budget',
      '• "What is the root cause of the incident?" — dependency-aware RCA',
      '• "Which service is slowest / erroring / using the most CPU?"',
      '• "Show open incidents" or "Any recent deployments?"',
      '• "When will memory or disk run out?" — capacity forecast',
      '• "What should I do?" — prioritised recommendations',
    ].join('\n');
  }

  if (/root cause|why|cause|explain/.test(q)) {
    const target = open[0]?.serviceId ? s.services.find((x) => x.id === open[0].serviceId) : degraded[0];
    if (!target) return 'Nothing is anomalous right now, so there is no root cause to report. All services are within thresholds.';
    const { root, chain } = rootCauseFrom(target.id);
    if (!root) return 'I could not resolve a root cause.';
    const faults = root.activeFaults.map((f) => f.label).join('; ') || 'metric saturation without an injected fault signal';
    const lines = [
      `Most likely root cause: **${root.name}** — ${faults}.`,
      `Blast radius: ${chain.map((c) => c.name).join(' → ')}.`,
      `Evidence: CPU ${fmt(root.cpu)}%, memory ${fmt(root.mem)}%, p95 ${fmt(root.latency)} ms (baseline ${root.baseLatency} ms), errors ${fmt(root.errorRate, 2)}%, pods ${root.readyPods}/${root.desiredReplicas} ready.`,
    ];
    const rel = s.deployments.find((d) => d.serviceId === root.id && Date.now() - d.startedAt < 20 * 60_000);
    if (rel) lines.push(`Correlated change: release ${rel.toVersion} (${rel.status.replace('_', ' ')}) ${Math.round((Date.now() - rel.startedAt) / 60000)} min ago.`);
    lines.push('Open the incident and press **Analyze** for the full chain and runbook suggestions.');
    return lines.join('\n');
  }

  if (/fleet|overall|status|how.*(doing|going)|health|summary/.test(q)) {
    const budget = s.series.length ? 100 - s.series.slice(-120).reduce((a, p) => a + p.errorRate, 0) / Math.min(120, s.series.length) : 100;
    return [
      `Fleet: ${s.services.length - degraded.length}/${s.services.length} services healthy${degraded.length ? `, ${degraded.length} need attention (${degraded.map((d) => d.name).join(', ')})` : ''}.`,
      `Open incidents: ${open.length} (${open.filter((i) => i.severity === 'critical').length} critical).`,
      `Availability over the last ~4 min: ${fmt(budget, 2)}%.`,
      `This host (real): CPU ${fmt(host.cpuPct, 0)}%, memory ${fmt(host.memPct, 0)}%, disk ${host.diskPct === null ? 'n/a' : fmt(host.diskPct, 0) + '%'}.`,
    ].join('\n');
  }

  if (/incident|alert|firing|open/.test(q)) {
    if (!open.length) return 'No open incidents. Alert rules are evaluating every 2 seconds.';
    return ['Open incidents:', ...open.slice(0, 8).map((i) => `• [${i.severity}] ${i.title} — ${i.status}`)].join('\n');
  }

  if (/slow|latency|p95|lag/.test(q)) {
    const list = top(s.services, (x) => x.latency / x.baseLatency);
    return ['Slowest services relative to their baseline:', ...list.map((x) => `• ${x.name}: p95 ${fmt(x.latency)} ms (baseline ${x.baseLatency} ms)`)].join('\n');
  }

  if (/error|5xx|fail|500/.test(q)) {
    const list = top(s.services, (x) => x.errorRate);
    return ['Highest error rates:', ...list.map((x) => `• ${x.name}: ${fmt(x.errorRate, 2)}% errors at ${fmt(x.rps)} rps`)].join('\n');
  }

  if (/cpu|memory|mem\b|ram|saturat|busy/.test(q)) {
    const list = top(s.services, (x) => Math.max(x.cpu, x.mem));
    return ['Highest resource pressure:', ...list.map((x) => `• ${x.name}: CPU ${fmt(x.cpu)}%, memory ${fmt(x.mem)}%`)].join('\n');
  }

  if (/forecast|run out|full|exhaust|capacity|disk/.test(q)) {
    const f = forecasts();
    return ['Capacity forecast (least-squares trend):', ...f.slice(0, 5).map((x) => `• ${x.serviceName}: ${x.verdict}`)].join('\n');
  }

  if (/deploy|release|rollout|version/.test(q)) {
    if (!s.deployments.length) return 'No deployments recorded.';
    return ['Recent deployments:', ...s.deployments.slice(0, 6).map((d) => `• ${d.serviceName} ${d.fromVersion} → ${d.toVersion} — ${d.status.replace('_', ' ')} (${d.actor}, ${Math.round((Date.now() - d.startedAt) / 60000)} min ago)`)].join('\n');
  }

  if (/uptime|probe|check|down|reachable|endpoint/.test(q)) {
    if (!s.probes.length) return 'No uptime checks configured yet. Add an HTTP check on the Uptime page.';
    return ['Uptime checks:', ...s.probes.map((p) => {
      const last = p.results.at(-1);
      return `• ${p.name} (${p.source === 'http' ? 'real HTTP' : 'demo'}): ${last ? (last.ok ? 'up' : 'DOWN') : 'no data yet'}${last?.latencyMs !== undefined ? `, ${last.latencyMs} ms` : ''}`;
    })].join('\n');
  }

  if (/do|next|recommend|fix|action|should|what now/.test(q)) {
    const recs: string[] = [];
    for (const svc of top(s.services, (x) => (isAnomalous(x) ? 1 : 0) * (x.errorRate + x.cpu / 10), 4)) {
      if (!isAnomalous(svc)) continue;
      const { root } = rootCauseFrom(svc.id);
      const target = root ?? svc;
      if (target.activeFaults.some((f) => f.type === 'bad-release')) recs.push(`Roll back ${target.name} (regression after release) — runbook "Roll back last release".`);
      else if (target.activeFaults.some((f) => f.type === 'crash' || f.type === 'memleak')) recs.push(`Restart ${target.name} pods to clear ${target.activeFaults.some((f) => f.type === 'crash') ? 'the crash loop' : 'the memory leak'} — runbook "Restart service pods".`);
      else if (target.cpu > 85) recs.push(`Scale ${target.name} out by one replica — runbook "Scale out +1 replica".`);
      else if (target.kind === 'db') recs.push(`Check ${target.name} lock contention — runbook "Database connection triage".`);
      else recs.push(`Investigate ${target.name}: error rate ${fmt(target.errorRate, 2)}%, p95 ${fmt(target.latency)} ms.`);
    }
    if (!recs.length) return 'Everything is within thresholds. No action needed; keep watching the error budget.';
    return ['Prioritised next steps:', ...[...new Set(recs)].slice(0, 5).map((r, i) => `${i + 1}. ${r}`)].join('\n');
  }

  if (/runbook|playbook/.test(q)) {
    return ['Available runbooks:', '• Restart service pods', '• Roll back last release', '• Scale out +1 replica', '• Database connection triage', '• Cache health check', '• Host health check (real)'].join('\n');
  }

  return [
    'I could not map that question to a specific check, but here is the current picture:',
    `• ${s.services.length - degraded.length}/${s.services.length} services healthy, ${open.length} open incident(s).`,
    '• Ask about root cause, slow or erroring services, deployments, forecasts, uptime, or "what should I do?"',
  ].join('\n');
}

/** Public entry point used by the API route. */
export async function answer(question: string): Promise<{ reply: string; source: string }> {
  const q = question.trim();
  if (!q) return { reply: 'Ask me something about the fleet, an incident, or a service.', source: 'rule-based' };
  const provider = aiProvider();
  if (provider !== 'rule-based') {
    try {
      const context = JSON.stringify(await stateSummary());
      const out = await llmComplete(SYSTEM_PROMPT, `Current state (JSON):\n${context}\n\nQuestion: ${q}`);
      if (out && out.text) return { reply: out.text, source: out.source };
    } catch (e) {
      const fallback = await ruleBasedAnswer(q);
      return { reply: `${fallback}\n\n(LLM unavailable, answered from rules: ${(e as Error).message})`, source: 'rule-based' };
    }
  }
  return { reply: await ruleBasedAnswer(q), source: 'rule-based' };
}
