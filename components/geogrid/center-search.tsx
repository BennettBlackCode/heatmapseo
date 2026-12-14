"use client";

/**
 * The grid's Centre box. Type a town, ZIP code or address (Google Places autocomplete,
 * when a Places key is set), or paste coordinates or a Google Maps link, and the grid
 * moves there. It's for a business that wants to rank in a town it isn't in, or a
 * service-area business whose pin is far from where its customers are.
 */
import { useEffect, useId, useRef, useState } from "react";
import { CircleNotch, Crosshair, MapPin } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { parsePoint } from "@/tools/geogrid/parse";
import type { Suggestion } from "@/tools/geogrid/places";
import type { LatLng } from "@/tools/geogrid/types";

export interface CenterPick {
  center: LatLng;
  /** Short: the place's name, or the coordinates. */
  label: string;
  /** With the town and state, for a tooltip. */
  full: string;
}

type Option = { key: string; name: string; secondary?: string; point?: LatLng; place?: Suggestion };

const coords = (p: LatLng) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;

/** `near` is where the grid is now: suggestions lean toward it. `places`: town and address search is available. */
export function CenterSearch({ near, places, onPick, className = "" }: { near: LatLng; places: boolean; onPick: (p: CenterPick) => void; className?: string }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [suggest, setSuggest] = useState<{ q: string; items: Suggestion[]; error?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const session = useRef("");

  const q = query.trim();
  const point = parsePoint(q);
  const search = places && !point && q.length >= 2;
  // Rounded, so dragging the grid a little doesn't start a new search.
  const nearKey = `${near.lat.toFixed(2)},${near.lng.toFixed(2)}`;

  useEffect(() => {
    if (!search) return;
    session.current ||= crypto.randomUUID();
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/geogrid/places/autocomplete?kind=area&q=${encodeURIComponent(q)}&s=${session.current}&near=${nearKey}`, { signal: ctl.signal })
        .then((r) => r.json() as Promise<{ suggestions?: Suggestion[]; error?: string }>)
        .then((j) => {
          setSuggest({ q, items: (j.suggestions ?? []).slice(0, 5), error: j.error });
          setActive(0);
        })
        .catch((e) => e?.name !== "AbortError" && setSuggest({ q, items: [], error: "Search failed. Try again." }));
    }, 160);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, search, nearKey]);

  const options: Option[] = point
    ? [{ key: "point", name: coords(point), secondary: "Coordinates", point }]
    : search && suggest
      ? suggest.items.map((s) => ({ key: s.placeId, name: s.name, secondary: s.secondary, place: s }))
      : [];
  const loading = search && suggest?.q !== q;
  const hint = !q ? null : !places && !point ? "Paste coordinates like 30.2672, -97.7431 or a Google Maps link." : !loading && search && !options.length && !suggest?.error ? "No match. Try a town and state, or a ZIP code." : null;
  const shownError = error ?? (search && !loading ? suggest?.error : undefined) ?? null;

  const finish = (p: CenterPick) => {
    onPick(p);
    setQuery("");
    setSuggest(null);
    setError(null);
  };

  const choose = async (o: Option) => {
    if (o.point) return finish({ center: o.point, label: o.name, full: o.name });
    if (!o.place) return;
    setBusy(o.key);
    setError(null);
    try {
      const r = await fetch(`/api/geogrid/places/locate?id=${encodeURIComponent(o.place.placeId)}&s=${session.current}`);
      const j = (await r.json()) as { lat?: number; lng?: number; error?: string };
      if (typeof j.lat !== "number" || typeof j.lng !== "number") throw new Error(j.error ?? "Couldn't find that place.");
      // The details call ends the autocomplete session (Google bills the two together).
      session.current = "";
      finish({ center: { lat: j.lat, lng: j.lng }, label: o.name, full: [o.name, o.secondary].filter(Boolean).join(", ") });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't find that place.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={className}>
      <div className="relative">
        <Crosshair weight="bold" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && options.length) {
              e.preventDefault();
              setActive((a) => (a + 1) % options.length);
            } else if (e.key === "ArrowUp" && options.length) {
              e.preventDefault();
              setActive((a) => (a - 1 + options.length) % options.length);
            } else if (e.key === "Enter" && options.length) {
              e.preventDefault();
              void choose(options[Math.min(active, options.length - 1)]);
            } else if (e.key === "Escape") setQuery("");
          }}
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={options.length ? `${id}-${Math.min(active, options.length - 1)}` : undefined}
          aria-autocomplete="list"
          aria-label="Centre the grid on a place"
          placeholder={places ? "Town, ZIP or address" : "Coordinates or Maps link"}
          className={`h-8 w-full rounded-[10px] border border-border-strong bg-surface pr-8 pl-8 text-small outline-none placeholder:text-fg-subtle focus:border-fg`}
        />
        {(loading || busy) && <CircleNotch weight="bold" aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 animate-spin text-fg-subtle" />}
      </div>
      {options.length > 0 && (
        <ul id={`${id}-list`} role="listbox" aria-label="Places" className={`mt-1.5 transition-opacity ${loading ? "opacity-50" : ""}`}>
          {options.map((o, n) => (
            <li key={o.key} id={`${id}-${n}`} role="option" aria-selected={n === active}>
              <button
                type="button"
                tabIndex={-1}
                disabled={!!busy}
                onMouseEnter={() => setActive(n)}
                onClick={() => void choose(o)}
                className={`flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors disabled:opacity-60 ${focusRing} ${n === active ? "bg-hover" : ""}`}
              >
                <MapPin weight="fill" className={`size-3.5 shrink-0 text-fg-muted ${busy === o.key ? "animate-pulse" : ""}`} />
                <span className="min-w-0 flex-1 truncate text-caption">
                  <span className="font-medium text-fg">{o.name}</span>
                  {o.secondary && <span className="text-fg-muted"> · {o.secondary}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {(shownError || hint) && <p className={`mt-1.5 px-0.5 text-caption ${shownError ? "text-bad" : "text-fg-muted"}`}>{shownError ?? hint}</p>}
    </div>
  );
}
