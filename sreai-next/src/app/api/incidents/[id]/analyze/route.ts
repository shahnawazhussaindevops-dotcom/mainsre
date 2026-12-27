import { getStore, audit } from '@/lib/sim/store';
import { analyzeIncident } from '@/lib/analysis';
import { aiProvider, llmComplete } from '@/lib/ai';
import { fail, handle, ok, ACTOR } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Root-cause analysis. The dependency-aware rule engine always runs; when an LLM
// key is configured it also writes a narrative grounded in the same evidence.
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  return handle(async () => {
    const inc = getStore().incidents.find((i) => i.id === params.id);
    if (!inc) return fail('Incident not found.', 404);

    const analysis = analyzeIncident(inc);
    if (aiProvider() !== 'rule-based') {
      try {
        const out = await llmComplete(
          'You are a senior SRE writing a brief incident root-cause narrative (max 120 words). Use only the evidence given.',
          JSON.stringify({ incident: inc.title, severity: inc.severity, summary: analysis.summary, chain: analysis.chain, evidence: analysis.evidence }),
        );
        if (out?.text) {
          analysis.narrative = out.text;
          analysis.source = out.source;
        }
      } catch (e) {
        analysis.narrative = `LLM narrative unavailable: ${(e as Error).message}`;
      }
    }
    inc.analysis = analysis;
    inc.updatedAt = Date.now();
    inc.timeline.push({ ts: Date.now(), action: 'analysis', note: `Root cause: ${analysis.rootServiceName ?? 'unknown'} (confidence ${Math.round(analysis.confidence * 100)}%)`, actor: 'system' });
    audit(ACTOR, 'incident.analyze', inc.title, analysis.rootServiceName ?? 'unknown');
    return ok(analysis);
  });
}
