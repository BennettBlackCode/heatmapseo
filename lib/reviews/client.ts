"use client";

import { useEffect, useState } from "react";
import type { BusinessRef } from "@/tools/gbp-audit/types";
import type { Business, ProviderId } from "@/tools/geogrid/types";
import type { ReviewRun, ReviewsInput, RunSummary } from "@/tools/reviews/types";

const base = "/api/reviews/runs";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function read<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || "That didn't work. Try again.");
  return body;
}

export const startRun = async (input: ReviewsInput) => (await read<{ run: ReviewRun }>(await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }))).run;
export const deleteRun = async (id: string) => void (await read(await fetch(`${base}/${encodeURIComponent(id)}`, { method: "DELETE" })));

/** The most-reviewed listings in the business's category nearby. Paid: only on request. */
export const findNearby = async (business: Business) =>
  read<{ competitors: BusinessRef[]; category: string | null }>(await fetch("/api/reviews/nearby", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business }) }));

export interface RunList {
  runs: RunSummary[];
  provider: ProviderId | null;
  loaded: boolean;
  /** Set when the server can't store runs (no database, or the migration is missing). */
  error: string | null;
}

/** Every run, newest first, as summaries. */
export function useRuns(): RunList {
  const [state, setState] = useState<RunList>({ runs: [], provider: null, loaded: false, error: null });
  useEffect(() => {
    let alive = true;
    fetch(base)
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { runs?: RunSummary[]; provider?: ProviderId; error?: string };
        if (alive) setState({ runs: body.runs ?? [], provider: body.provider ?? null, loaded: true, error: res.ok ? null : body.error || "Couldn't load runs." });
      })
      .catch(() => alive && setState({ runs: [], provider: null, loaded: true, error: "Couldn't load runs." }));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

/**
 * One run, kept moving: while it is unfinished, ask the server for the next
 * slice, show what came back, wait as long as it says, and ask again. Leaving
 * the page stops the loop; coming back resumes it.
 */
export function useRun(id: string) {
  const [run, setRun] = useState<ReviewRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`${base}/${encodeURIComponent(id)}`);
        if (res.status === 404) return void (alive && setGone(true));
        let current = (await read<{ run: ReviewRun }>(res)).run;
        if (!alive) return;
        setRun(current);
        setError(null);
        let strikes = 0;
        while (alive && current.status === "running") {
          try {
            const step = await read<{ run: ReviewRun; waitMs: number }>(await fetch(`${base}/${encodeURIComponent(id)}/advance`, { method: "POST" }));
            if (!alive) return;
            strikes = 0;
            current = step.run;
            setRun(step.run);
            setError(null);
            if (step.waitMs) await sleep(step.waitMs);
          } catch (e) {
            // A dropped connection shouldn't end the run. Three in a row and we stop asking; reopening the page picks it up.
            if (++strikes >= 3) return void (alive && setError(e instanceof Error ? e.message : "The run stopped responding."));
            await sleep(4000);
          }
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "Couldn't load this run.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  return { run, error, gone, setShareToken: (token: string | null) => setRun((r) => (r ? { ...r, shareToken: token } : r)) };
}
