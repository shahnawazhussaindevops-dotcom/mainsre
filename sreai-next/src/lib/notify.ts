// Outbound notifications (Slack incoming webhook). Fire-and-forget: a failing
// webhook must never break the monitoring loop.
import type { Incident } from '@/lib/types';
import { getStore } from '@/lib/sim/store';

export function slackConfigured(): boolean {
  const s = getStore().settings;
  return Boolean(s.slackEnabled && s.slackWebhookUrl.trim());
}

export async function sendSlack(text: string, blocks?: unknown[]): Promise<{ ok: boolean; error?: string }> {
  const url = getStore().settings.slackWebhookUrl.trim();
  if (!url) return { ok: false, error: 'No Slack webhook configured.' };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, blocks }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return { ok: false, error: `Slack responded ${res.status}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function notifyIncident(incident: Incident, event: 'opened' | 'resolved'): Promise<void> {
  if (!slackConfigured()) return;
  // Only page humans for critical incidents on open; always announce resolutions of critical ones.
  if (event === 'opened' && incident.severity !== 'critical') return;
  if (event === 'resolved' && incident.severity !== 'critical') return;
  const icon = event === 'resolved' ? ':white_check_mark:' : incident.severity === 'critical' ? ':rotating_light:' : ':warning:';
  const text = `${icon} *${event === 'opened' ? 'Incident opened' : 'Incident resolved'}* — ${incident.title} (${incident.serviceName}, ${incident.severity})`;
  await sendSlack(text);
}
