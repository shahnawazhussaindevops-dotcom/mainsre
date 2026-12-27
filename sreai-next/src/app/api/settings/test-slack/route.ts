import { sendSlack } from '@/lib/notify';
import { handle, ok, ACTOR } from '@/lib/http';
import { audit } from '@/lib/sim/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST() {
  return handle(async () => {
    const res = await sendSlack(':wave: SREAI test notification — your Slack webhook is connected.');
    audit(ACTOR, 'slack.test', 'webhook', res.ok ? 'ok' : res.error ?? 'failed');
    return ok(res);
  });
}
