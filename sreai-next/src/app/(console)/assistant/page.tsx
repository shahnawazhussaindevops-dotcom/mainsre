'use client';

import { useEffect, useRef, useState } from 'react';
import { Bot, Send, Sparkles, User } from 'lucide-react';
import { useSre } from '@/components/providers/SreProvider';
import { PageHeader, Section } from '@/components/ui';
import { RichText } from '@/components/ui/RichText';

interface Msg { role: 'user' | 'assistant'; text: string; source?: string }

const SUGGESTIONS = [
  'How is the fleet doing right now?',
  'What is the root cause of the open incidents?',
  'Which service is using the most resources?',
  'Are any uptime checks failing?',
  'Which alert rules are firing?',
  'Summarise the last deployment.',
];

export default function AssistantPage() {
  const { state } = useSre();
  const [messages, setMessages] = useState<Msg[]>([
    { role: 'assistant', text: 'Hi, I am the ops assistant. Ask about the fleet, incidents, alerts, uptime or deployments. I answer from live data, and I explain my source.' },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, busy]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setMessages((m) => [...m, { role: 'user', text: q }]);
    setInput('');
    setBusy(true);
    try {
      const res = await fetch('/api/assistant', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: q }) });
      const d = (await res.json()) as { reply?: string; source?: string; error?: string };
      setMessages((m) => [...m, { role: 'assistant', text: d.reply ?? d.error ?? 'No answer.', source: d.source }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', text: `Request failed: ${(e as Error).message}` }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="AI assistant"
        subtitle="Ask operational questions. With ANTHROPIC_API_KEY or OPENAI_API_KEY set, answers come from an LLM grounded in a live snapshot; otherwise a rule-based engine answers from the same data."
        actions={state && <span className={state.integrations.ai === 'rule-based' ? 'pill-mute' : 'pill-violet'}>{state.integrations.ai === 'rule-based' ? 'rule-based' : state.integrations.ai}</span>}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section className="flex flex-col xl:col-span-2" title="Conversation" hint="context = live fleet snapshot">
          <div className="scroll-thin flex h-[460px] flex-col gap-4 overflow-y-auto pr-1">
            {messages.map((m, i) => (
              <div key={i} className={`fade-in flex gap-3 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
                <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${m.role === 'user' ? 'bg-neon-cyan/15 text-neon-cyan' : 'bg-neon-violet/15 text-neon-violet'}`}>
                  {m.role === 'user' ? <User size={15} /> : <Bot size={15} />}
                </div>
                <div className={`max-w-[85%] rounded-2xl px-4 py-3 ${m.role === 'user' ? 'bg-neon-cyan/10 text-mist-100' : 'bg-ink-900/70 border border-white/[0.05]'}`}>
                  {m.role === 'user' ? <div className="text-sm">{m.text}</div> : <RichText text={m.text} />}
                  {m.source && <div className="mt-2 font-mono text-[10px] text-mist-400">source: {m.source}</div>}
                </div>
              </div>
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-sm text-mist-400">
                <Sparkles size={14} className="animate-pulse text-neon-violet" /> Checking live data…
              </div>
            )}
            <div ref={bottom} />
          </div>
          <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <input className="input" placeholder="Ask about incidents, latency, a service…" value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} aria-label="Message" />
            <button className="btn-primary" disabled={busy || !input.trim()} type="submit"><Send size={15} /> Send</button>
          </form>
        </Section>

        <Section title="Try asking" hint="one click to send">
          <div className="flex flex-col gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} className="panel-hover rounded-xl px-3 py-2.5 text-left text-sm text-mist-200" onClick={() => send(s)} disabled={busy}>{s}</button>
            ))}
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-mist-400">The assistant can read incidents, alerts, uptime and host metrics. It cannot change anything; to act, use the relevant page or a runbook.</p>
        </Section>
      </div>
    </>
  );
}
