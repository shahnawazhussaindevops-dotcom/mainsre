import { getStore, audit } from '@/lib/sim/store';
import { body, handle, ok, fail, ACTOR } from '@/lib/http';
import { resetStore } from '@/lib/sim/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function publicSettings() {
  const s = getStore().settings;
  return {
    autoIncidents: s.autoIncidents,
    slackEnabled: s.slackEnabled,
    slackConfigured: Boolean(s.slackWebhookUrl),
    sloTarget: s.sloTarget,
    faultRate: s.faultRate,
    demoFaultsEnabled: s.demoFaultsEnabled,
  };
}

export async function GET() {
  return ok(publicSettings());
}

export async function PATCH(req: Request) {
  return handle(async () => {
    const s = getStore().settings;
    const b = await body<{
      autoIncidents: boolean; slackEnabled: boolean; slackWebhookUrl: string; sloTarget: number; faultRate: number; demoFaultsEnabled: boolean;
    }>(req);
    if (b.autoIncidents !== undefined) s.autoIncidents = Boolean(b.autoIncidents);
    if (b.slackEnabled !== undefined) s.slackEnabled = Boolean(b.slackEnabled);
    if (b.demoFaultsEnabled !== undefined) s.demoFaultsEnabled = Boolean(b.demoFaultsEnabled);
    if (b.slackWebhookUrl !== undefined) {
      const url = String(b.slackWebhookUrl).trim();
      if (url && !/^https:\/\/hooks\.slack\.com\//.test(url)) return fail('Slack webhook must start with https://hooks.slack.com/');
      s.slackWebhookUrl = url;
    }
    if (b.sloTarget !== undefined) {
      const t = Number(b.sloTarget);
      if (!(t >= 90 && t < 100)) return fail('SLO target must be between 90 and 100.');
      s.sloTarget = t;
    }
    if (b.faultRate !== undefined) {
      const r = Number(b.faultRate);
      if (!(r >= 0 && r <= 0.2)) return fail('Fault rate must be between 0 and 0.2.');
      s.faultRate = r;
    }
    audit(ACTOR, 'settings.update', 'settings', Object.keys(b).join(','));
    return ok(publicSettings());
  });
}

// Reset the demo universe to its initial state (keeps the HTTP probe loop running).
export async function POST() {
  return handle(async () => {
    resetStore();
    audit(ACTOR, 'demo.reset', 'fleet');
    return ok({ ok: true });
  });
}
