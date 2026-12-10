"use client";

import { useCallback, useEffect, useState } from "react";
import type { Report } from "@/tools/ai-visibility/analyze";
import type { AiAnswer, AiProviderId, AiRun, AiVisibilityInput } from "@/tools/ai-visibility/types";

export interface RunDetail {
  run: AiRun;
  answers: AiAnswer[];
  report: Report;
}

const base = "/api/ai-visibility/runs";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function read<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || "That didn't work. Try again.");
  return body;
}

export const startRun = async (input: AiVisibilityInput) => (await read<{ run: AiRun }>(await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }))).run;
export const deleteRun = async (id: string) => void (await read(await fetch(`${base}/${encodeURIComponent(id)}`, { method: "DELETE" })));

export interface RunList {
  runs: AiRun[];
  provider: AiProviderId | null;
  loaded: boolean;
  /** Set when the server can't store runs (no database, or the migration is missing). */
  error: string | null;
}

/** Every check, newest first. */
export function useRuns(): RunList {
  const [state, setState] = useState<RunList>({ runs: [], provider: null, loaded: false, error: null });
  useEffect(() => {
    let alive = true;
    fetch(base)
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { runs?: AiRun[]; provider?: AiProviderId; error?: string };
        if (alive) setState({ runs: body.runs ?? [], provider: body.provider ?? null, loaded: true, error: res.ok ? null : body.error || "Couldn't load checks." });
      })
      .catch(() => alive && setState({ runs: [], provider: null, loaded: true, error: "Couldn't load checks." }));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

/**
 * One check, kept moving. While the run is unfinished this asks the server for
 * the next slice of work, shows what came back, waits as long as the server
 * says, and asks again. Leaving the page stops the loop; coming back resumes it.
 */
export function useRun(id: string) {
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  /** Bumped to start the loop again (after "retry failed"). */
  const [round, setRound] = useState(0);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`${base}/${encodeURIComponent(id)}`);
        if (res.status === 404) return void (alive && setGone(true));
        let current = await read<RunDetail>(res);
        if (!alive) return;
        setDetail(current);
        setError(null);
        let strikes = 0;
        while (alive && current.run.status === "running") {
          try {
            const step = await read<RunDetail & { waitMs: number }>(await fetch(`${base}/${encodeURIComponent(id)}/advance`, { method: "POST" }));
            if (!alive) return;
            strikes = 0;
            current = step;
            setDetail(step);
            setError(null);
            if (step.waitMs) await sleep(step.waitMs);
          } catch (e) {
            // A dropped connection shouldn't end the run. Three in a row and we stop asking; reopening the page picks it up.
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
  }, [id, round]);

  const retry = useCallback(async () => {
    await read(await fetch(`${base}/${encodeURIComponent(id)}/retry`, { method: "POST" }));
    setRound((r) => r + 1);
  }, [id]);

  return { detail, error, gone, retry };
}
