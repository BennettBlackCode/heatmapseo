import { DIRECTORY } from "@/tools/citations/directories";
import { buildReport, FIELD_LABEL, verdictOf } from "@/tools/citations/report";
import { FIELDS, type CitationRun } from "@/tools/citations/types";

export const runSlug = (run: CitationRun) => `${run.business.name}-citations-${run.createdAt.slice(0, 10)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const STATUS = { good: "Correct", fix: "Needs fix", missing: "Not listed", unchecked: "Can't check", pending: "Pending" } as const;

/** One row per directory, then the other sites that mention the business. */
export function runCsv(run: CitationRun) {
  const r = buildReport(run);
  const head = ["directory", "domain", "status", ...FIELDS.flatMap((f) => [FIELD_LABEL[f].toLowerCase(), `${FIELD_LABEL[f].toLowerCase()}_seen`, `${FIELD_LABEL[f].toLowerCase()}_from`]), "url", "claim_url"];
  const rows = run.listings.map((l) => {
    const d = DIRECTORY[l.dir];
    return [d?.name ?? l.dir, d?.domain ?? "", STATUS[verdictOf(l)], ...FIELDS.flatMap((f) => [l.fields?.[f].state ?? "", l.fields?.[f].seen ?? "", l.fields?.[f].from ?? ""]), l.url ?? "", d?.claim ?? ""];
  });
  const others = run.others.map((o) => [o.domain, o.domain, "Other site", "", "", "", "", "", "", o.phone ?? "", o.phoneSeen ?? "", "", "", "", "", o.url, ""]);
  const meta = [
    `# Citations · ${run.nap.name} · ${run.createdAt}${run.provider === "mock" ? " · DEMO DATA" : ""}`,
    `# Checked against: ${[run.nap.address, run.nap.phone, run.nap.website].filter(Boolean).join(" | ")}`,
    `# Score ${r.score} · live ${r.live}/${r.checked} · needs fix ${r.toFix} · not listed ${r.missing} · can't check ${r.unchecked}`,
  ];
  return [...meta, ...[head, ...rows, ...others].map((row) => row.map(cell).join(","))].join("\n");
}
