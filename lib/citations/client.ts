"use client";

import { useCallback, useEffect, useState } from "react";
import type { CitationInput, CitationRun, CitationSummary } from "@/tools/citations/types";
import type { ProviderId } from "@/tools/geogrid/types";

const base = "/api/citations/runs";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function read<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || "That didn't work. Try again.");
  return body;
}

/** Start a check. Nothing is searched yet: the run page's loop does the work. */
export const startRun = async (input: CitationInput) => (await read<{ run: CitationRun }>(await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }))).run;
export const deleteRun = async (id: string) => void (await read(await fetch(`${base}/${encodeURIComponent(id)}`, { method: "DELETE" })));

/** The phone, website and address on the Google profile. One paid lookup. */
export const lookupProfile = async (business: CitationInput["business"]) => read<{ phone: string; website: string; address: string }>(await fetch("/api/citations/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business }) }));

export interface RunList {
  runs: CitationSummary[];
  provider: ProviderId | null;
  loaded: boolean;
  /** Set when the server can't store checks (no database, or the migration is missing). */
  error: string | null;
}

let cache: RunList | null = null;

/** Every check, newest first. */
export function useCitationRuns(): RunList {
  const [state, setState] = useState<RunList>(cache ?? { runs: [], provider: null, loaded: false, error: null });
  useEffect(() => {
    let alive = true;
    fetch(base)
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { runs?: CitationSummary[]; provider?: ProviderId; error?: string };
        cache = { runs: body.runs ?? [], provider: body.provider ?? null, loaded: true, error: res.ok ? null : body.error || "Couldn't load checks." };
        if (alive) setState(cache);
      })
      .catch(() => alive && setState({ runs: [], provider: null, loaded: true, error: "Couldn't load checks." }));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

/**
 * One check, kept moving. While it is unfinished this asks the server for the
 * next slice of work, shows what came back, waits as long as the server says,
 * and asks again. Leaving the page stops the loop; coming back resumes it.
 */
export function useCitationRun(id: string) {
  const [run, setRun] = useState<CitationRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`${base}/${encodeURIComponent(id)}`);
        if (res.status === 404) return void (alive && setGone(true));
        let current = (await read<{ run: CitationRun }>(res)).run;
        if (!alive) return;
        setRun(current);
        setError(null);
        let strikes = 0;
        while (alive && current.status === "running") {
          try {
            const step = await read<{ run: CitationRun; waitMs: number }>(await fetch(`${base}/${encodeURIComponent(id)}/advance`, { method: "POST" }));
            if (!alive) return;
            strikes = 0;
            current = step.run;
            setRun(step.run);
            setError(null);
            if (step.waitMs) await sleep(step.waitMs);
          } catch (e) {
            // A dropped connection shouldn't end the check. Three in a row and we stop asking; reopening the page picks it up.
            if (++strikes >= 3) return void (alive && setError(e instanceof Error ? e.message : "The check stopped responding."));
            await sleep(4000);
          }
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "Couldn't load this check.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  const setShareToken = useCallback((shareToken: string | null) => setRun((r) => (r ? { ...r, shareToken } : r)), []);
  return { run, error, gone, setShareToken };
}

/** Load one check without advancing it (to compare against an earlier date). */
export async function fetchRun(id: string): Promise<CitationRun | null> {
  try {
    const res = await fetch(`${base}/${encodeURIComponent(id)}`);
    return res.ok ? ((await res.json()) as { run: CitationRun }).run : null;
  } catch {
    return null;
  }
}

/** Checks of the same business, oldest first: the history a date picker walks. */
export const historyOf = (runs: CitationSummary[], businessId: string) => runs.filter((r) => r.business.id === businessId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
