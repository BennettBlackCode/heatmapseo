"use client";

import { fmtDateYear } from "@/lib/geogrid/format";
import { buildReport, scoreTone, TONE_TOKEN } from "@/tools/gbp-audit/report";
import type { Audit } from "@/tools/gbp-audit/types";

export const auditSlug = (audit: Audit) => `${audit.business.name}-gbp-audit-${audit.createdAt.slice(0, 10)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per audit item: you, the competitor average, then each competitor. */
export function auditCsv(audit: Audit) {
  const r = buildReport(audit);
  const names = [audit.subject.name, ...audit.competitors.map((c) => c.name)];
  const rows = [
    ["item", names[0], "competitor_avg", ...names.slice(1)],
    ["Score", r.scores[0], r.rivalScore ?? "", ...r.scores.slice(1)],
    ...r.rows.map((row) => [row.label, row.cells[0].text, row.avg, ...row.cells.slice(1).map((c) => c.text)]),
  ];
  const meta = `# GBP audit · ${audit.subject.name} · ${audit.createdAt}${audit.provider === "mock" ? " · DEMO DATA" : ""}`;
  return [meta, ...rows.map((row) => row.map(cell).join(","))].join("\n");
}

/**
 * A PNG of the head-to-head table, drawn straight onto a canvas in the current
 * theme's colours (no DOM capture, so it looks the same on every browser).
 */
export async function auditPng(audit: Audit): Promise<Blob> {
  const r = buildReport(audit);
  const names = [audit.subject.name, ...audit.competitors.map((c) => c.name)];
  const root = getComputedStyle(document.documentElement);
  const token = (name: string) => root.getPropertyValue(name).trim();
  const sans = getComputedStyle(document.body).fontFamily;
  // Numbers use the body font too, like the app.
  const mono = sans;

  const pad = 36;
  const labelW = 210;
  const colW = 168;
  const head = 132;
  const rowH = 40;
  const cols = names.length + (audit.competitors.length ? 1 : 0);
  const width = pad * 2 + labelW + colW * cols;
  const height = head + 54 + rowH * r.rows.length + pad + 14;
  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas isn't available");
  ctx.scale(dpr, dpr);
  await document.fonts?.ready;

  const fit = (text: string, max: number) => {
    if (ctx.measureText(text).width <= max) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  };

  ctx.fillStyle = token("--surface");
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "alphabetic";

  // Title, date and the score.
  ctx.fillStyle = token("--fg");
  ctx.font = `600 24px ${sans}`;
  ctx.fillText(fit(audit.subject.name, width - pad * 2 - 150), pad, 58);
  ctx.font = `500 13.5px ${sans}`;
  ctx.fillText(`GBP audit  ·  ${fmtDateYear(audit.createdAt)}${audit.provider === "mock" ? "  ·  Demo data" : ""}`, pad, 84);
  ctx.textAlign = "right";
  ctx.fillStyle = token(TONE_TOKEN[scoreTone(r.score)]);
  ctx.font = `600 44px ${sans}`;
  ctx.fillText(String(r.score), width - pad, 66);
  ctx.fillStyle = token("--fg");
  ctx.font = `500 12.5px ${sans}`;
  ctx.fillText(r.rivalScore === null ? "Score" : `Score  ·  competitors ${r.rivalScore}`, width - pad, 88);

  // Column heads.
  const x = (col: number) => pad + labelW + colW * col;
  const top = head;
  ctx.textAlign = "left";
  ctx.font = `600 13px ${sans}`;
  ctx.fillStyle = token("--fg");
  const heads = [names[0], ...(audit.competitors.length ? ["Competitor avg"] : []), ...names.slice(1)];
  heads.forEach((h, i) => ctx.fillText(fit(h, colW - 18), x(i), top + 22));
  ctx.font = `500 12px ${mono}`;
  const headScores = [r.scores[0], ...(audit.competitors.length ? [r.rivalScore ?? 0] : []), ...r.scores.slice(1)];
  headScores.forEach((s, i) => ctx.fillText(String(s), x(i), top + 40));
  ctx.fillStyle = token("--border-strong");
  ctx.fillRect(pad, top + 53, width - pad * 2, 1);

  r.rows.forEach((row, n) => {
    const y = top + 54 + rowH * n;
    if (n) {
      ctx.fillStyle = token("--border");
      ctx.fillRect(pad, y, width - pad * 2, 1);
    }
    const base = y + rowH / 2 + 4.5;
    ctx.fillStyle = token("--fg");
    ctx.font = `500 13px ${sans}`;
    ctx.fillText(row.label, pad, base);
    const texts = [row.cells[0], ...(audit.competitors.length ? [{ text: row.avg, tone: "plain" as const }] : []), ...row.cells.slice(1)];
    texts.forEach((c, i) => {
      ctx.font = `${c.tone === "plain" ? 500 : 600} 13px ${/^[\d.,%/]+$/.test(c.text) ? mono : sans}`;
      const text = fit(c.text, colW - 26);
      if (c.tone !== "plain") {
        const w = ctx.measureText(text).width + 16;
        ctx.fillStyle = token(c.tone === "best" ? "--good-soft" : "--bad-soft");
        ctx.beginPath();
        ctx.roundRect(x(i) - 8, y + 8, w, rowH - 16, 8);
        ctx.fill();
      }
      ctx.fillStyle = token(c.tone === "best" ? "--good" : c.tone === "gap" ? "--bad" : "--fg");
      ctx.fillText(text, x(i), base);
    });
  });

  ctx.fillStyle = token("--fg");
  ctx.font = `500 11px ${sans}`;
  ctx.textAlign = "right";
  ctx.fillText("HeatmapSEO", width - pad, height - 18);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't render the image"))), "image/png"));
}
