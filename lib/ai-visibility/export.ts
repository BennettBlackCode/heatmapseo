import { markdownToText } from "@/tools/ai-visibility/analyze";
import { ENGINES } from "@/tools/ai-visibility/engines";
import type { RunDetail } from "./client";

export function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fileSlug = ({ run }: RunDetail) => `ai-visibility-${run.business.name}-${run.createdAt.slice(0, 10)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// A leading =, +, - or @ would run as a formula in a spreadsheet. Answers are someone else's text.
const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** One row per prompt × engine: was the business named, where, who else, and the answer itself. */
export function runCsv({ run, answers, report }: RunDetail) {
  const rows: unknown[][] = [["Prompt", "Engine", "Model", "Status", "Mentioned", "Position", "Own site cited", "Competitors named", "Sources", "Cost (USD)", "Answer"]];
  for (const a of answers) {
    const info = report.answers[a.i];
    rows.push([
      run.prompts[a.prompt],
      ENGINES[a.engine].label,
      a.model ?? "",
      a.status === "done" ? "answered" : a.status,
      info ? (info.mentioned ? "yes" : "no") : "",
      info?.position ?? "",
      info ? (info.cited ? "yes" : "no") : "",
      info?.competitors.join("; ") ?? "",
      [...new Set((a.sources ?? []).map((s) => s.domain))].join("; "),
      run.provider === "mock" ? "" : (a.cost ?? ""),
      a.markdown ? markdownToText(a.markdown).trim() : (a.error ?? ""),
    ]);
  }
  return new Blob([rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
}

export const runJson = (detail: RunDetail) => new Blob([JSON.stringify(detail, null, 2)], { type: "application/json" });
