import { ok } from '@/lib/http';

// Liveness endpoint. The console can add it as a real uptime check on itself.
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return ok({ status: 'ok', ts: Date.now(), uptimeSec: Math.round(process.uptime()) });
}
