"use client";

/**
 * A client's portal in the browser: its link and switches, through
 * /api/clients/<id>/portal. Each change saves by itself and shows at once;
 * a change the server refuses is put back.
 */
import { useCallback, useEffect, useState } from "react";
import type { PortalSettings } from "./portal";

export interface PortalState {
  on: boolean;
  /** The client's link. Null only when the portal was never turned on. */
  url: string | null;
  settings: PortalSettings;
  keywords: string[];
}

export type PortalPatch = Partial<Omit<PortalSettings, "sections">> & { sections?: Partial<PortalSettings["sections"]> };

async function call(id: string, method: "GET" | "PATCH" | "POST", body?: unknown): Promise<PortalState> {
  const res = await fetch(`/api/clients/${encodeURIComponent(id)}/portal`, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const json = (await res.json().catch(() => null)) as (PortalState & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error || `That didn't work (${res.status}).`);
  return json;
}

/** `state` is null while loading; `error` is set when the portal can't be read (no database). */
export function usePortal(id: string) {
  const [state, setState] = useState<PortalState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    call(id, "GET")
      .then((s) => alive && setState(s))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [id]);

  /** Save a change. Resolves when the server has it; throws its message, after putting the old state back. */
  const update = useCallback(
    async (patch: PortalPatch) => {
      const before = state;
      if (before) setState({ ...before, on: patch.on ?? before.on, settings: { ...before.settings, ...patch, sections: { ...before.settings.sections, ...patch.sections } } });
      try {
        const next = await call(id, "PATCH", patch);
        setState(next);
        return next;
      } catch (e) {
        if (before) setState(before);
        throw e;
      }
    },
    [id, state],
  );

  /** "Make a new link". */
  const rotate = useCallback(async () => {
    const next = await call(id, "POST");
    setState(next);
    return next;
  }, [id]);

  return { state, error, update, rotate };
}
