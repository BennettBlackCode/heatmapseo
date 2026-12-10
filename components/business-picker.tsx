"use client";

/**
 * The business picker, shared by every tool that starts from "which business?".
 *
 * Clients come first: before anything is typed the field lists them, so a
 * client is one click away, and typing filters them before any search runs.
 * Below them: businesses this tool used before (`recent`), then Google Places
 * autocomplete while typing (when a key is set), the provider's Maps listings
 * search for anything autocomplete misses, and pasted Maps links, Place IDs,
 * CIDs and coordinates.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { CircleNotch, MagnifyingGlass, Star, Storefront } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { useClients } from "@/lib/clients/store";
import { clientMatches } from "@/lib/clients/types";
import type { Suggestion } from "@/tools/geogrid/places";
import type { Business } from "@/tools/geogrid/types";

const label = "text-small font-semibold text-fg";
const input = `h-10 w-full rounded-[12px] border border-border-strong bg-surface px-3 text-small outline-none transition-colors placeholder:text-fg-subtle focus:border-fg`;

type Found = { q: string; items: Business[]; error?: string };

/** Pasted links, Place IDs, CIDs and coordinates go straight to the provider lookup. */
const SPECIAL_INPUT = /^(https?:|ChIJ|GhIJ|place_id:|cid:|\d{15,}|-?\d{1,3}\.\d+\s*,)/i;
/** Clients listed before anything is typed; typing narrows the rest down. */
const CLIENTS_SHOWN = 8;

let autocompleteCache: boolean | null = null;

/** One business in a list. A client gets a filled dark badge and its label. */
export function BusinessRow({ b, onClick, busy, client, tag }: { b: Pick<Business, "name" | "address" | "rating">; onClick: () => void; busy?: boolean; client?: boolean; tag?: string | null }) {
  return (
    <li>
      <button type="button" onClick={onClick} disabled={busy} className={`flex w-full items-center gap-3 rounded-[12px] px-2 py-2 text-left transition-colors hover:bg-hover disabled:opacity-60 ${focusRing}`}>
        <span className={`grid size-9 shrink-0 place-items-center rounded-full ${client ? "bg-inverse text-inverse-fg" : "bg-chip"}`}>
          <Storefront weight="fill" className={`size-4 ${busy ? "animate-pulse" : ""}`} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-small font-medium">{b.name}</span>
            {tag && <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-px text-micro font-medium text-accent">{tag}</span>}
          </span>
          {b.address && <span className="block truncate text-caption text-fg-muted">{b.address}</span>}
        </span>
        {b.rating != null && (
          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-caption text-fg-muted">
            <Star weight="fill" className="size-3 text-star" />
            {b.rating.toFixed(1)}
          </span>
        )}
      </button>
    </li>
  );
}

/** `initialQuery` is text the field starts with, as if it had just been typed: the search runs straight away. */
export function BusinessPicker({ onPick, demo, recent = [], clients: withClients = true, autoFocus = true, initialQuery = "" }: { onPick: (b: Business) => void; demo: boolean; recent?: Business[]; clients?: boolean; autoFocus?: boolean; initialQuery?: string }) {
  const { clients: allClients } = useClients();
  const [query, setQuery] = useState(initialQuery);
  const [acEnabled, setAcEnabled] = useState<boolean | null>(autocompleteCache);
  const [suggest, setSuggest] = useState<{ q: string; items: Suggestion[]; error?: string } | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  /** The query the user asked to run through the Maps listings search. */
  const [mapsFor, setMapsFor] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const session = useRef<string>("");

  const q = query.trim();
  const useAc = acEnabled === true && !demo && !SPECIAL_INPUT.test(q);
  const runMaps = acEnabled !== null && (!useAc || mapsFor === q);

  const clients = useMemo(() => (withClients ? allClients : []), [withClients, allClients]);
  const clientIds = useMemo(() => new Set(clients.flatMap((c) => [c.id, c.business.placeId].filter(Boolean) as string[])), [clients]);
  const shownClients = clients.filter((c) => clientMatches(c, q)).slice(0, q ? 5 : CLIENTS_SHOWN);
  const shownRecent = q ? [] : recent.filter((b) => !clientIds.has(b.id)).slice(0, 4);
  const pinned = shownClients.length + shownRecent.length > 0;

  useEffect(() => {
    if (autocompleteCache !== null) return;
    fetch("/api/geogrid/config")
      .then((r) => r.json() as Promise<{ autocomplete?: boolean }>)
      .then((j) => setAcEnabled((autocompleteCache = !!j.autocomplete)))
      .catch(() => setAcEnabled((autocompleteCache = false)));
  }, []);

  // Google autocomplete: fast and cheap, so it runs as you type.
  useEffect(() => {
    if (!useAc || q.length < 2) return;
    session.current ||= crypto.randomUUID();
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/geogrid/places/autocomplete?q=${encodeURIComponent(q)}&s=${session.current}`, { signal: ctl.signal })
        .then((r) => r.json() as Promise<{ suggestions: Suggestion[]; error?: string }>)
        .then((j) => setSuggest({ q, items: j.suggestions ?? [], error: j.error }))
        .catch((e) => e?.name !== "AbortError" && setSuggest({ q, items: [], error: "Search failed. Try again." }));
    }, 140);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, useAc]);

  // Maps listings search (finds service-area businesses). Real lookups cost money: wait for a pause.
  useEffect(() => {
    if (!runMaps) return;
    const ctl = new AbortController();
    const t = setTimeout(
      () => {
        fetch(`/api/geogrid/businesses?q=${encodeURIComponent(q)}`, { signal: ctl.signal })
          .then((r) => r.json() as Promise<{ businesses: Business[]; error?: string }>)
          .then((j) => setFound({ q, items: j.businesses ?? [], error: j.error }))
          .catch((e) => e?.name !== "AbortError" && setFound({ q, items: [], error: "Search failed. Try again." }));
      },
      q && !mapsFor ? 380 : 0,
    );
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, runMaps, mapsFor]);

  const pickSuggestion = async (s: Suggestion) => {
    setPicking(s.placeId);
    setPickError(null);
    try {
      const r = await fetch(`/api/geogrid/places/details?id=${encodeURIComponent(s.placeId)}&s=${session.current}`);
      const j = (await r.json()) as { business?: Business; error?: string };
      if (!j.business) throw new Error(j.error ?? "Couldn't load that business.");
      session.current = "";
      onPick(j.business);
    } catch (e) {
      setPickError(e instanceof Error ? e.message : "Couldn't load that business.");
    } finally {
      setPicking(null);
    }
  };

  const showSuggest = useAc && q.length >= 2;
  const suggestStale = suggest?.q !== q;
  const mapsStale = found?.q !== q;
  // With clients or recent businesses to show, an empty field lists only those.
  const mapsItems = runMaps && found && (q || !pinned) ? found.items.filter((b) => !clientIds.has(b.id) && !(b.placeId && clientIds.has(b.placeId))).slice(0, q ? 8 : 5) : [];
  const suggestItems = (suggest?.items ?? []).filter((s) => !clientIds.has(s.placeId)).slice(0, 6);
  const error = pickError ?? (showSuggest ? suggest?.error : undefined) ?? (runMaps && !mapsStale && (q || !pinned) ? found?.error : undefined);
  // A lookup is under way (a pasted ID or link takes a second or two: say so).
  const loading = (runMaps && !!q && mapsStale) || (showSuggest && suggestStale);
  const lookingUp = loading && SPECIAL_INPUT.test(q);
  const searched = showSuggest ? suggestItems.length > 0 : mapsItems.length > 0;

  return (
    <div>
      <label className="relative block">
        <MagnifyingGlass weight="bold" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-subtle" />
        <input
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setMapsFor(null);
            setPickError(null);
          }}
          placeholder={clients.length ? "Client, business or Maps link" : "Business name, Maps link, Place ID or CID"}
          aria-label="Find a business"
          className={`${input} pl-9 ${loading ? "pr-9" : ""}`}
        />
        {loading && <CircleNotch weight="bold" aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-fg-subtle" />}
      </label>
      <div className="mt-2 min-h-[72px]" aria-live="polite">
        {error && <p className="px-1 py-2 text-caption text-bad">{error}</p>}
        {lookingUp && !error && (
          <p className="flex items-center gap-2 px-1 py-2 text-caption text-fg-muted">
            <CircleNotch weight="bold" className="size-3.5 animate-spin" /> Looking up that business…
          </p>
        )}

        {pinned && (
          <ul aria-label={shownClients.length ? "Clients" : "Recent businesses"}>
            {shownClients.map((c) => (
              <BusinessRow key={c.id} b={c.business} client tag={c.label} onClick={() => onPick(c.business)} />
            ))}
            {shownRecent.map((b) => (
              <BusinessRow key={b.id} b={b} onClick={() => onPick(b)} />
            ))}
          </ul>
        )}

        {showSuggest && (
          <ul className={`transition-opacity ${suggestStale && suggest ? "opacity-50" : ""} ${pinned && suggestItems.length ? "mt-1 border-t border-border pt-1" : ""}`}>
            {suggestItems.map((s) => (
              <BusinessRow key={s.placeId} b={{ name: s.name, address: s.secondary }} busy={picking === s.placeId} onClick={() => pickSuggestion(s)} />
            ))}
          </ul>
        )}

        {showSuggest && mapsFor !== q && !suggestStale && (
          <button type="button" onClick={() => setMapsFor(q)} className={`mt-1 w-full rounded-[12px] px-2 py-2 text-left text-caption text-fg-muted hover:bg-hover hover:text-fg ${focusRing}`}>
            {suggest?.items.length || pinned ? "Not here? " : "No match. "}
            <span className="font-medium text-fg underline decoration-border-strong underline-offset-2">Search Maps listings</span>
          </button>
        )}

        {runMaps && (q || !pinned) && (
          <>
            {!q && demo && mapsItems.length > 0 && <div className={`${label} px-1 pt-1 pb-1.5`}>Sample businesses</div>}
            {!found?.error && !mapsStale && !lookingUp && mapsItems.length === 0 && !shownClients.length && (
              <p className="px-1 py-2 text-caption leading-[1.5] text-fg-muted">{q.length < 3 ? "Type a business name and city." : "No match. Try adding the city, or paste the business's Google Maps link."}</p>
            )}
            <ul className={`transition-opacity ${mapsStale && found ? "opacity-50" : ""} ${(showSuggest && searched) || (pinned && mapsItems.length) ? "mt-1 border-t border-border pt-1" : ""}`}>
              {mapsItems.map((b) => (
                <BusinessRow key={b.id} b={b} onClick={() => onPick(b)} />
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
