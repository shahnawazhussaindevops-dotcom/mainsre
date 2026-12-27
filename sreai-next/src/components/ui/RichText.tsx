// Renders the small subset of Markdown our assistant and analysis produce:
// **bold**, `code`, bullets (•, -, *), and numbered lists.
import { Fragment, type ReactNode } from 'react';

function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) return <strong key={i} className="font-semibold text-mist-100">{p.slice(2, -2)}</strong>;
    if (p.startsWith('`') && p.endsWith('`')) return <code key={i} className="rounded bg-white/[0.07] px-1 py-0.5 font-mono text-[12px] text-neon-cyan">{p.slice(1, -1)}</code>;
    return <Fragment key={i}>{p}</Fragment>;
  });
}

export function RichText({ text, className = '' }: { text: string; className?: string }) {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = (key: number) => {
    if (!bullets.length) return;
    out.push(
      <ul key={`ul-${key}`} className="my-1 flex flex-col gap-1 pl-1">
        {bullets.map((b, i) => (
          <li key={i} className="flex gap-2"><span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-neon-cyan" /><span>{inline(b)}</span></li>
        ))}
      </ul>,
    );
    bullets = [];
  };
  lines.forEach((raw, i) => {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*(?:[•\-*])\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet) {
      bullets.push(bullet[1]);
    } else if (numbered) {
      bullets.push(numbered[1]);
    } else {
      flush(i);
      if (line.trim()) out.push(<p key={i} className="my-0.5">{inline(line)}</p>);
    }
  });
  flush(lines.length);
  return <div className={`text-sm leading-relaxed text-mist-200 ${className}`}>{out}</div>;
}
