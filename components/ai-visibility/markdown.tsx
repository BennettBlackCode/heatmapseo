import { isCitationPill } from "@/tools/ai-visibility/analyze";
import { cleanDomain, type Mention } from "@/tools/ai-visibility/match";

/**
 * An engine's answer, rendered from its markdown with the business highlighted.
 *
 * Deliberately small: headings, paragraphs, lists, rules, bold and links are
 * all an answer uses. Everything becomes React elements (never raw HTML), links
 * are http(s) only, and images are dropped: answers are someone else's text.
 */

type Block = { kind: "h"; text: string } | { kind: "p"; text: string } | { kind: "ul" | "ol"; items: string[] } | { kind: "hr" };

function blocks(markdown: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", text: para.join(" ") });
    para = [];
  };
  const source = markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, "$1");
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    const item = /^(?:([*+-])|\d+[.)])\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flush();
      if (out.length && out[out.length - 1].kind !== "hr") out.push({ kind: "hr" });
    } else if (heading) {
      flush();
      out.push({ kind: "h", text: heading[1] });
    } else if (item) {
      flush();
      const kind = item[1] ? "ul" : "ol";
      const last = out[out.length - 1];
      if (last?.kind === kind) last.items.push(item[2]);
      else out.push({ kind, items: [item[2]] });
    } else para.push(line);
  }
  flush();
  while (out[out.length - 1]?.kind === "hr") out.pop();
  return out;
}

const INLINE = /\[((?:[^[\]]|\[[^\]]*\])*)\]\((https?:\/\/[^)\s]+)\)|\*\*([^*]+)\*\*/g;
const mark = "rounded-[5px] bg-accent-soft px-[3px] py-px font-semibold text-accent [box-decoration-break:clone]";

function Marked({ text, find }: { text: string; find: (text: string) => Mention[] }) {
  const hits = find(text);
  if (!hits.length) return text;
  const parts: React.ReactNode[] = [];
  let at = 0;
  hits.forEach((m, i) => {
    if (m.start > at) parts.push(text.slice(at, m.start));
    parts.push(
      <mark key={i} className={mark}>
        {text.slice(m.start, m.end)}
      </mark>,
    );
    at = m.end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

function Inline({ text, find }: { text: string; find: (text: string) => Mention[] }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  let key = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) parts.push(<Marked key={key++} text={text.slice(at, m.index)} find={find} />);
    if (m[3] !== undefined) {
      parts.push(
        <strong key={key++} className="font-semibold">
          <Marked text={m[3].replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")} find={find} />
        </strong>,
      );
    } else if (isCitationPill(m[1], m[2])) {
      parts.push(
        <a key={key++} href={m[2]} target="_blank" rel="noreferrer noopener nofollow" className="mx-0.5 inline-block max-w-[160px] truncate rounded-[5px] bg-chip px-1.5 align-middle font-mono text-micro leading-[18px] hover:bg-selected">
          {cleanDomain(m[2]) || m[1]}
        </a>,
      );
    } else {
      parts.push(
        <a key={key++} href={m[2]} target="_blank" rel="noreferrer noopener nofollow" className="underline decoration-border-strong underline-offset-2 hover:decoration-fg">
          <Marked text={m[1]} find={find} />
        </a>,
      );
    }
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push(<Marked key={key++} text={text.slice(at)} find={find} />);
  return parts;
}

export function Answer({ markdown, find }: { markdown: string; find: (text: string) => Mention[] }) {
  return (
    <div className="text-body leading-[1.6] break-words">
      {blocks(markdown).map((b, i) => {
        if (b.kind === "hr") return <hr key={i} className="my-4 border-border" />;
        if (b.kind === "h") {
          return (
            <h4 key={i} className="mt-4 mb-1 text-nav font-semibold first:mt-0">
              <Inline text={b.text} find={find} />
            </h4>
          );
        }
        if (b.kind === "p") {
          return (
            <p key={i} className="mt-2.5 first:mt-0">
              <Inline text={b.text} find={find} />
            </p>
          );
        }
        const List = b.kind;
        return (
          <List key={i} className={`mt-2 space-y-1.5 pl-5 ${b.kind === "ul" ? "list-disc" : "list-decimal"}`}>
            {b.items.map((item, at) => (
              <li key={at}>
                <Inline text={item} find={find} />
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
