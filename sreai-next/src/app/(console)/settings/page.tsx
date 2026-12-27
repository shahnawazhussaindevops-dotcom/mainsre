'use client';

import { useState } from 'react';
import { Bell, Plug, RotateCcw, Save, Send, ShieldCheck } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { PageHeader, Section, Skeleton, Toggle } from '@/components/ui';

export default function SettingsPage() {
  const { state, call, toast, refresh } = useSre();
  const [webhook, setWebhook] = useState('');
  const [sloDraft, setSloDraft] = useState<number | null>(null);
  const [faultDraft, setFaultDraft] = useState<number | null>(null);

  if (!state) return <><PageHeader title="Settings" /><Skeleton className="h-96" /></>;

  const s = state.settings;
  const slo = sloDraft ?? s.sloTarget;
  const faultRate = faultDraft ?? s.faultRate;
  const integ = state.integrations;

  const patch = async (body: Record<string, unknown>, msg = 'Settings saved') => {
    const r = await call('PATCH', '/api/settings', body);
    if (r) toast(msg, 'ok');
    await refresh();
  };

  return (
    <>
      <PageHeader title="Settings" subtitle="Alerting, SLOs, Slack notifications and integrations. Secrets are stored on the server and never sent back to the browser." />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Section title="Automation" hint="how incidents are opened">
          <div className="flex flex-col gap-4">
            <Row label="Open incidents automatically" desc="Alert rules and failing uptime checks create incidents without manual steps." on={s.autoIncidents} onChange={(v) => patch({ autoIncidents: v })} />
            <Row label="Demo faults" desc="Lets the simulation produce random faults so the console has realistic activity." on={s.demoFaultsEnabled} onChange={(v) => patch({ demoFaultsEnabled: v })} />
            <div>
              <label className="flex items-center justify-between text-sm text-mist-200" htmlFor="fault-rate">
                <span>Demo fault rate</span>
                <span className="font-mono text-xs text-mist-400">{(faultRate * 100).toFixed(1)}% per tick</span>
              </label>
              <input id="fault-rate" type="range" min={0} max={0.2} step={0.005} value={faultRate} onChange={(e) => setFaultDraft(Number(e.target.value))} onMouseUp={() => { if (faultDraft !== null) { patch({ faultRate: faultDraft }); setFaultDraft(null); } }} onTouchEnd={() => { if (faultDraft !== null) { patch({ faultRate: faultDraft }); setFaultDraft(null); } }} className="mt-2 w-full accent-cyan-400" />
            </div>
          </div>
        </Section>

        <Section title="SLO" hint="error budget is computed from availability">
          <div className="flex flex-col gap-3">
            <label className="flex items-center justify-between text-sm text-mist-200" htmlFor="slo">
              <span>Availability target</span>
              <span className="font-mono text-neon-cyan">{slo.toFixed(2)}%</span>
            </label>
            <input id="slo" type="range" min={90} max={99.99} step={0.01} value={slo} onChange={(e) => setSloDraft(Number(e.target.value))} onMouseUp={() => { if (sloDraft !== null) { patch({ sloTarget: sloDraft }); setSloDraft(null); } }} onTouchEnd={() => { if (sloDraft !== null) { patch({ sloTarget: sloDraft }); setSloDraft(null); } }} className="w-full accent-cyan-400" />
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <Metric label="Availability" value={`${state.slo.availability.toFixed(3)}%`} />
              <Metric label="Budget left" value={`${state.slo.budgetRemainingPct.toFixed(1)}%`} />
              <Metric label="Burn rate" value={`${state.slo.burnRate.toFixed(2)}×`} />
            </div>
          </div>
        </Section>

        <Section title="Slack notifications" hint={integ.slack ? 'connected' : 'not configured'}>
          <div className="flex flex-col gap-3">
            <Row label="Send incident notifications" desc="Posts when incidents open or resolve." on={s.slackEnabled} onChange={(v) => patch({ slackEnabled: v })} />
            <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (!webhook.trim()) return; patch({ slackWebhookUrl: webhook.trim() }, 'Webhook saved'); setWebhook(''); }}>
              <label className="text-xs text-mist-300" htmlFor="webhook">Incoming webhook URL {s.slackConfigured && <span className="pill-green ml-2">saved</span>}</label>
              <div className="flex gap-2">
                <input id="webhook" className="input" type="url" placeholder="https://hooks.slack.com/services/…" value={webhook} onChange={(e) => setWebhook(e.target.value)} />
                <button className="btn-ghost btn-sm" type="submit"><Save size={14} /></button>
              </div>
            </form>
            <button className="btn-ghost btn-sm self-start" disabled={!s.slackConfigured} onClick={async () => { const r = await call<{ ok: boolean; error?: string }>('POST', '/api/settings/test-slack'); if (r) toast(r.ok ? 'Test message sent to Slack' : `Slack error: ${r.error}`, r.ok ? 'ok' : 'error'); }}>
              <Send size={14} /> Send test message
            </button>
          </div>
        </Section>

        <Section title="Integrations" hint="which data sources are live">
          <ul className="flex flex-col gap-2 text-sm">
            <Integration name="Host metrics (CPU, memory, disk)" live hint="read from this machine" />
            <Integration name="HTTP uptime checks" live hint="performed by this server" />
            <Integration name="Prometheus" live={integ.prometheus} hint={integ.prometheus ? 'PROMETHEUS_URL set' : 'set PROMETHEUS_URL to enable'} />
            <Integration name="Slack" live={integ.slack} hint={integ.slack ? 'webhook configured' : 'configure above'} />
            <Integration name="Local read-only runbook commands" live={integ.localExec} hint={integ.localExec ? 'SREAI_LOCAL_EXEC=1' : 'set SREAI_LOCAL_EXEC=1 to enable'} />
            <Integration name="Kubernetes" live={false} hint="simulated — see README for the API hook" />
            <Integration name={`AI (${integ.ai})`} live={integ.ai !== 'rule-based'} hint={integ.ai === 'rule-based' ? 'rule-based answers' : 'LLM API key set'} />
          </ul>
        </Section>

        <Section title="Demo data" hint="resets the simulated fleet only">
          <div className="flex flex-col gap-3 text-sm text-mist-300">
            <p>Resets services, pods, incidents, deployments, logs and alert states to their starting point. Real host metrics and uptime history are not affected.</p>
            <button className="btn-danger btn-sm self-start" onClick={async () => {
              if (!confirm('Reset the demo fleet to its initial state?')) return;
              const r = await call('POST', '/api/settings');
              if (r) toast('Demo fleet reset', 'ok');
            }}><RotateCcw size={14} /> Reset demo fleet</button>
          </div>
        </Section>

        <Section title="Security" hint="what this console does and does not do">
          <ul className="flex flex-col gap-2 text-xs leading-relaxed text-mist-300">
            <li className="flex gap-2"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-neon-green" /> Only http(s) URLs are accepted for uptime checks. Checks follow redirects and can reach private addresses on this server's network, so only add endpoints you own.</li>
            <li className="flex gap-2"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-neon-green" /> Slack webhooks must be on hooks.slack.com and are never returned to the browser.</li>
            <li className="flex gap-2"><Bell size={14} className="mt-0.5 shrink-0 text-neon-amber" /> There is no login in this build. Put the console behind your SSO or VPN before exposing it.</li>
            <li className="flex gap-2"><Plug size={14} className="mt-0.5 shrink-0 text-mist-400" /> API keys are read from environment variables only.</li>
          </ul>
        </Section>
      </div>
    </>
  );
}

function Row({ label, desc, on, onChange }: { label: string; desc: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <div className="text-sm text-mist-100">{label}</div>
        <div className="text-xs text-mist-400">{desc}</div>
      </div>
      <Toggle on={on} onChange={onChange} label={label} />
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/[0.05] bg-ink-900/50 p-2.5">
      <div className="cap text-[10px]">{label}</div>
      <div className="mt-0.5 font-mono text-sm text-mist-100">{value}</div>
    </div>
  );
}

function Integration({ name, live, hint }: { name: string; live: boolean; hint: string }) {
  return (
    <li className="flex items-center gap-3 rounded-xl border border-white/[0.05] bg-ink-900/40 px-3 py-2.5">
      <span className={`h-2 w-2 rounded-full ${live ? 'bg-neon-green shadow-[0_0_8px_#37e39b]' : 'bg-mist-400/50'}`} />
      <span className="text-mist-100">{name}</span>
      <span className="ml-auto text-right text-[11px] text-mist-400">{hint}</span>
    </li>
  );
}
